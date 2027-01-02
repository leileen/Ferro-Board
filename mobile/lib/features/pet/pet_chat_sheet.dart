import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../sync/sync_controller.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../workspace/workspace_controller.dart';

/// 2-way Ferro Pet Chat (MCP Agent `ferro_pet_ask` confirmations + BYOK AI / local briefing).
/// Renders inside Bottom Sheet (Compact/Medium) or Bottom-Right Popover (Expanded).
class PetChatContent extends ConsumerStatefulWidget {
  const PetChatContent({super.key, required this.onClose, this.isSheet = false});
  final VoidCallback onClose;
  final bool isSheet;

  @override
  ConsumerState<PetChatContent> createState() => _PetChatContentState();
}

class _PetChatContentState extends ConsumerState<PetChatContent> {
  final _inputCtrl = TextEditingController();

  @override
  void dispose() {
    _inputCtrl.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _inputCtrl.text.trim();
    if (text.isEmpty) return;
    _inputCtrl.clear();
    await ref.read(petChatProvider.notifier).sendUserMessage(text);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final chat = ref.watch(petChatProvider);
    final bottomInset = widget.isSheet ? MediaQuery.viewInsetsOf(context).bottom : 0.0;

    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Column(
        mainAxisSize: widget.isSheet ? MainAxisSize.min : MainAxisSize.max,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 8, 10),
            child: Row(
              children: [
                FerroPetAvatar(size: 32, hasPendingAsk: chat.hasPendingAsk),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(s.petTitle,
                          style: TextStyle(
                              fontSize: 13.5, fontWeight: FontWeight.w700, color: t.textPrimary)),
                      Text(s.petSubtitle, style: TextStyle(fontSize: 11, color: t.textMuted)),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: widget.onClose,
                  icon: Icon(LucideIcons.x, size: 17, color: t.textMuted),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
          ),
          Divider(height: 1, thickness: 0.7, color: t.hairline),
          Flexible(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 360),
              child: ListView.separated(
                padding: const EdgeInsets.all(12),
                itemCount: chat.messages.length,
                separatorBuilder: (_, _) => const SizedBox(height: 10),
                itemBuilder: (context, i) => _PetMessageBubble(message: chat.messages[i]),
              ),
            ),
          ),
          Divider(height: 1, thickness: 0.7, color: t.hairline),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 8, 10),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _inputCtrl,
                    onSubmitted: (_) => _send(),
                    style: TextStyle(fontSize: 13, color: t.textPrimary),
                    decoration: InputDecoration(
                      hintText: s.petInputHint,
                      hintStyle: TextStyle(fontSize: 12.5, color: t.textMuted),
                      isDense: true,
                      border: InputBorder.none,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: chat.busy ? null : _send,
                  icon: Icon(LucideIcons.send, size: 16, color: t.accent),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _PetMessageBubble extends ConsumerWidget {
  const _PetMessageBubble({required this.message});
  final PetMessage message;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final isUser = message.role == 'user';
    final ask = message.ask;

    return Align(
      alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 290),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: isUser ? t.accentSoft : t.cardSurface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: isUser ? t.accent.withValues(alpha: 0.4) : t.border,
            width: 0.8,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!isUser && message.source == 'mcp') ...[
              Text('MCP · ${ask?.agentName ?? "PC"}',
                  style: t.mono(size: 10, color: t.accent, weight: FontWeight.w600)),
              const SizedBox(height: 3),
            ],
            Text(
              message.text,
              style: TextStyle(fontSize: 12.5, color: t.textPrimary, height: 1.4),
            ),
            if (ask != null) ...[
              const SizedBox(height: 8),
              if (ask.resolved)
                Text(
                  '${s.resolved}: ${ask.selectedChoice ?? ""}',
                  style: t.mono(size: 10.5, color: t.success),
                )
              else
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (var idx = 0; idx < ask.choices.length; idx++)
                      InkWell(
                        borderRadius: BorderRadius.circular(8),
                        onTap: () async {
                          final choice = ask.choices[idx];
                          if (choice == 'Tạo ngay' && ask.question.startsWith('Tạo thẻ: ')) {
                            await ref.read(workspaceProvider.notifier).quickCreateTask(
                                  ask.question.substring('Tạo thẻ: '.length),
                                );
                          }
                          await ref.read(petChatProvider.notifier).respondToAsk(message.id, choice);
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          decoration: BoxDecoration(
                            color: idx == 0 ? t.accent : t.panelSurface,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: t.border, width: 0.7),
                          ),
                          child: Text(
                            ask.choices[idx],
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: idx == 0 ? t.onAccent : t.textSecondary,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
            ],
          ],
        ),
      ),
    );
  }
}
