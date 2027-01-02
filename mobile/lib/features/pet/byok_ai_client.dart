import 'dart:convert';
import 'dart:io';
import '../../bridge/mobile_secret_store.dart';
import '../../bridge/models.dart';

class ByokReply {
  final String text;
  final String source; // 'ai' | 'local'
  final String? suggestedTaskTitle;
  const ByokReply({
    required this.text,
    required this.source,
    this.suggestedTaskTitle,
  });
}

/// 2-way Pet Chat AI client supporting BYOK (Gemini / Claude / OpenAI) with keys
/// stored exclusively in `MobileSecretStore` (Android Keystore / iOS Keychain)
/// plus deterministic offline local Vault fallback matching PC `src-tauri/src/ai/pet_chat.rs`.
class ByokAiClient {
  ByokAiClient({required this.secrets});
  final SecretStorePort secrets;

  Future<ByokReply> sendMessage({
    required String provider, // 'gemini' | 'claude' | 'openai'
    required String message,
    required List<TaskDto> openTasks,
    required String localeCode,
  }) async {
    final trimmed = message.trim();
    final lower = trimmed.toLowerCase();
    final isVi = localeCode == 'vi';

    // Deterministic zero-latency local command handling.
    for (final prefix in ['/task ', 'tạo task ', 'create task ', 'add task ']) {
      if (lower.startsWith(prefix) && trimmed.length > prefix.length) {
        final title = trimmed.substring(prefix.length).trim();
        return ByokReply(
          text: isVi
              ? 'Sẵn sàng tạo thẻ "$title". Bấm nút xác nhận bên dưới để thêm vào Vault.'
              : 'Ready to create "$title". Confirm below to add to your Vault.',
          source: 'local',
          suggestedTaskTitle: title,
        );
      }
    }

    final apiKey = await secrets.read(SecretKeys.apiKeyFor(provider));
    if (apiKey == null || apiKey.trim().isEmpty) {
      return _localBriefing(openTasks, isVi, provider);
    }

    final context = openTasks.take(10).map((t) => '- [${t.priority}] ${t.title} (${t.status})').join('\n');
    final sysPrompt = isVi
        ? 'Bạn là Ferro Pet, trợ lý ngắn gọn trên di động của Ferro Board. Ngữ cảnh Vault:\n$context'
        : 'You are Ferro Pet, concise mobile assistant for Ferro Board. Vault context:\n$context';

    final client = HttpClient()..connectionTimeout = const Duration(seconds: 12);
    try {
      String replyText;
      switch (provider.toLowerCase()) {
        case 'claude':
          final req = await client.postUrl(Uri.parse('https://api.anthropic.com/v1/messages'));
          req.headers.contentType = ContentType.json;
          req.headers.set('x-api-key', apiKey);
          req.headers.set('anthropic-version', '2023-06-01');
          req.write(jsonEncode({
            'model': 'claude-3-5-sonnet-latest',
            'max_tokens': 300,
            'system': sysPrompt,
            'messages': [{'role': 'user', 'content': trimmed}],
          }));
          final resp = await req.close();
          final body = await resp.transform(utf8.decoder).join();
          if (resp.statusCode != 200) throw HttpException('Claude HTTP ${resp.statusCode}');
          final json = jsonDecode(body) as Map<String, dynamic>;
          replyText = ((json['content'] as List).first as Map)['text'] as String;
        case 'openai':
          final req = await client.postUrl(Uri.parse('https://api.openai.com/v1/chat/completions'));
          req.headers.contentType = ContentType.json;
          req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $apiKey');
          req.write(jsonEncode({
            'model': 'gpt-4o-mini',
            'max_tokens': 300,
            'messages': [
              {'role': 'system', 'content': sysPrompt},
              {'role': 'user', 'content': trimmed},
            ],
          }));
          final resp = await req.close();
          final body = await resp.transform(utf8.decoder).join();
          if (resp.statusCode != 200) throw HttpException('OpenAI HTTP ${resp.statusCode}');
          final json = jsonDecode(body) as Map<String, dynamic>;
          replyText = (((json['choices'] as List).first as Map)['message'] as Map)['content'] as String;
        default:
          final uri = Uri.parse(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
          );
          final req = await client.postUrl(uri);
          req.headers.contentType = ContentType.json;
          req.headers.set('x-goog-api-key', apiKey);
          req.write(jsonEncode({
            'system_instruction': {'parts': [{'text': sysPrompt}]},
            'contents': [{'parts': [{'text': trimmed}]}],
          }));
          final resp = await req.close();
          final body = await resp.transform(utf8.decoder).join();
          if (resp.statusCode != 200) throw HttpException('Gemini HTTP ${resp.statusCode}');
          final json = jsonDecode(body) as Map<String, dynamic>;
          final cand = ((json['candidates'] as List).first as Map)['content'] as Map;
          replyText = ((cand['parts'] as List).first as Map)['text'] as String;
      }
      return ByokReply(text: replyText.trim(), source: 'ai');
    } catch (e) {
      return ByokReply(
        text: isVi
            ? 'Không thể gọi ${provider.toUpperCase()} (${redactSecrets(e.toString())}). Đã chuyển sang chế độ cục bộ.'
            : 'Could not reach ${provider.toUpperCase()} (${redactSecrets(e.toString())}). Using local briefing.',
        source: 'local',
      );
    } finally {
      client.close(force: true);
    }
  }

  ByokReply _localBriefing(List<TaskDto> openTasks, bool isVi, String provider) {
    final doing = openTasks.where((t) => t.status == 'doing').length;
    final top = openTasks.firstOrNull;
    final tip = top != null ? '\n• Ưu tiên: ${top.title}' : '';
    final enTip = top != null ? '\n• Top priority: ${top.title}' : '';
    return ByokReply(
      text: isVi
          ? 'Tóm tắt cục bộ: ${openTasks.length} việc mở · $doing đang làm.$tip\n(Gõ `/task <tên>` hoặc thêm BYOK key ${provider.toUpperCase()} trong Cài đặt LAN.)'
          : 'Local briefing: ${openTasks.length} open · $doing in progress.$enTip\n(Type `/task <title>` or add a ${provider.toUpperCase()} BYOK key in LAN Settings.)',
      source: 'local',
    );
  }
}
