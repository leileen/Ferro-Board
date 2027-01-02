import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../workspace/workspace_controller.dart';

/// Markdown Docs Hub with YAML Frontmatter pills, quick edit, and live `[[CODE]]` task chips
/// that reflect real-time task status and open `TaskDetail` on tap.
class DocsScreen extends ConsumerStatefulWidget {
  const DocsScreen({super.key, required this.isExpanded});
  final bool isExpanded;

  @override
  ConsumerState<DocsScreen> createState() => _DocsScreenState();
}

class _DocsScreenState extends ConsumerState<DocsScreen> {
  bool _editing = false;
  late TextEditingController _editorCtrl;
  String? _loadedDocId;

  @override
  void initState() {
    super.initState();
    _editorCtrl = TextEditingController();
  }

  @override
  void dispose() {
    _editorCtrl.dispose();
    super.dispose();
  }

  void _syncEditor(DocItem doc) {
    if (_loadedDocId != doc.id) {
      _loadedDocId = doc.id;
      _editorCtrl.text = doc.content;
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final ws = ref.watch(workspaceProvider);
    final selectedDoc = ws.docs.where((d) => d.id == ws.selectedDocId).firstOrNull ??
        ws.docs.firstOrNull;
    if (selectedDoc != null) _syncEditor(selectedDoc);

    final listPane = ListView.separated(
      padding: EdgeInsets.fromLTRB(14, 14, 14, widget.isExpanded ? 24 : 104),
      itemCount: ws.docs.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (context, i) {
        final d = ws.docs[i];
        final active = selectedDoc?.id == d.id;
        return FerroSurface(
          radius: t.cardRadius,
          color: active ? t.accentSoft : t.cardSurface,
          borderColor: active ? t.accent.withValues(alpha: 0.45) : t.border,
          padding: const EdgeInsets.all(12),
          child: InkWell(
            onTap: () {
              ref.read(workspaceProvider.notifier).selectDoc(d.id);
              setState(() {
                _editing = false;
                _syncEditor(d);
              });
            },
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(LucideIcons.fileText, size: 15, color: active ? t.accent : t.textMuted),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        d.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: t.textPrimary,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(d.relPath, style: t.mono(size: 11, color: t.textMuted)),
              ],
            ),
          ),
        );
      },
    );

    final readerPane = selectedDoc == null
        ? Center(child: Text(s.docsTitle, style: TextStyle(color: t.textMuted)))
        : _buildReader(selectedDoc, ws, t, s);

    if (widget.isExpanded) {
      return Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(width: 268, child: listPane),
          VerticalDivider(width: 1, thickness: 0.7, color: t.hairline),
          Expanded(child: readerPane),
        ],
      );
    }

    return Column(
      children: [
        SizedBox(
          height: 82,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
            itemCount: ws.docs.length,
            separatorBuilder: (_, _) => const SizedBox(width: 10),
            itemBuilder: (context, i) {
              final d = ws.docs[i];
              final active = selectedDoc?.id == d.id;
              return SizedBox(
                width: 210,
                child: FerroSurface(
                  radius: 12,
                  color: active ? t.accentSoft : t.cardSurface,
                  borderColor: active ? t.accent.withValues(alpha: 0.45) : t.border,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: InkWell(
                    onTap: () {
                      ref.read(workspaceProvider.notifier).selectDoc(d.id);
                      setState(() {
                        _editing = false;
                        _syncEditor(d);
                      });
                    },
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          d.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: t.textPrimary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(d.relPath,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: t.mono(size: 10.5, color: t.textMuted)),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ),
        Expanded(child: readerPane),
      ],
    );
  }

  Widget _buildReader(DocItem doc, WorkspaceState ws, FerroThemeTokens t, FerroStrings s) {
    final parsed = _splitFrontmatter(doc.content);

    return ListView(
      padding: EdgeInsets.fromLTRB(18, 12, 18, widget.isExpanded ? 28 : 108),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                doc.title,
                style: TextStyle(
                  fontSize: 19,
                  fontWeight: FontWeight.w700,
                  color: t.textPrimary,
                ),
              ),
            ),
            TextButton.icon(
              onPressed: () {
                if (_editing) {
                  ref.read(workspaceProvider.notifier).updateDocContent(doc.id, _editorCtrl.text);
                }
                setState(() => _editing = !_editing);
              },
              icon: Icon(_editing ? LucideIcons.eye : LucideIcons.pencil, size: 15),
              label: Text(_editing ? s.previewMode : s.editMode),
            ),
          ],
        ),
        if (parsed.frontmatter.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              for (final entry in parsed.frontmatter.entries)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  decoration: BoxDecoration(
                    color: t.cardSurface,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: t.border, width: 0.8),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('${entry.key}: ', style: t.mono(size: 10.5, color: t.textMuted)),
                      Text(entry.value, style: t.mono(size: 10.5, color: t.textPrimary)),
                    ],
                  ),
                ),
            ],
          ),
        ],
        const SizedBox(height: 14),
        if (_editing)
          FerroSurface(
            radius: t.panelRadius,
            padding: const EdgeInsets.all(14),
            child: TextField(
              controller: _editorCtrl,
              maxLines: 14,
              onChanged: (v) => ref.read(workspaceProvider.notifier).updateDocContent(doc.id, v),
              style: t.mono(size: 13, color: t.textPrimary),
              decoration: const InputDecoration(border: InputBorder.none),
            ),
          )
        else
          FerroSurface(
            radius: t.panelRadius,
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final line in parsed.body.split('\n'))
                  _renderMarkdownLine(line, ws, t),
              ],
            ),
          ),
      ],
    );
  }

  Widget _renderMarkdownLine(String line, WorkspaceState ws, FerroThemeTokens t) {
    if (line.trim().isEmpty) return const SizedBox(height: 8);
    if (line.startsWith('# ')) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(
          line.substring(2),
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: t.textPrimary),
        ),
      );
    }
    if (line.startsWith('## ')) {
      return Padding(
        padding: const EdgeInsets.only(top: 10, bottom: 6),
        child: Text(
          line.substring(3),
          style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: t.textPrimary),
        ),
      );
    }

    final isBullet = line.trimLeft().startsWith('- ');
    final text = isBullet ? line.trimLeft().substring(2) : line;
    final spans = _parseInlineWithTaskChips(text, ws, t);

    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (isBullet)
            Padding(
              padding: const EdgeInsets.only(top: 8, right: 8),
              child: Container(
                width: 4.5,
                height: 4.5,
                decoration: BoxDecoration(color: t.textMuted, shape: BoxShape.circle),
              ),
            ),
          Expanded(
            child: RichText(
              text: TextSpan(
                style: TextStyle(
                  fontFamily: 'BeVietnamPro',
                  fontSize: 13.5,
                  height: 1.5,
                  color: t.textSecondary,
                ),
                children: spans,
              ),
            ),
          ),
        ],
      ),
    );
  }

  List<InlineSpan> _parseInlineWithTaskChips(String text, WorkspaceState ws, FerroThemeTokens t) {
    final regex = RegExp(r'\[\[([A-Za-z0-9]+-\d+)\]\]');
    final spans = <InlineSpan>[];
    var lastEnd = 0;

    for (final match in regex.allMatches(text)) {
      if (match.start > lastEnd) {
        spans.add(TextSpan(text: text.substring(lastEnd, match.start)));
      }
      final code = match.group(1)!.toUpperCase();
      final task = ws.taskByCode(code);
      final proj = task != null ? ws.projectById(task.projectId) : null;
      final chipColor = task != null
          ? FerroProjectColors.fromHex(proj?.color, key: proj?.key)
          : t.textMuted;

      spans.add(
        WidgetSpan(
          alignment: PlaceholderAlignment.middle,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2),
            child: InkWell(
              borderRadius: BorderRadius.circular(6),
              onTap: task == null
                  ? null
                  : () => ref.read(workspaceProvider.notifier).selectTask(task.id),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: chipColor.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: chipColor.withValues(alpha: 0.4), width: 0.8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: task?.isDone == true ? t.success : chipColor,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 4),
                    Text(
                      task != null ? '$code · ${task.status}' : code,
                      style: t.mono(size: 11, color: chipColor, weight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      lastEnd = match.end;
    }

    if (lastEnd < text.length) {
      spans.add(TextSpan(text: text.substring(lastEnd)));
    }
    return spans;
  }

  _ParsedDoc _splitFrontmatter(String raw) {
    final trimmed = raw.trimLeft();
    if (!trimmed.startsWith('---')) {
      return _ParsedDoc(const {}, raw);
    }
    final end = trimmed.indexOf('\n---', 3);
    if (end < 0) {
      return _ParsedDoc(const {}, raw);
    }
    final yaml = trimmed.substring(3, end).trim();
    final map = <String, String>{};
    for (final line in yaml.split('\n')) {
      final idx = line.indexOf(':');
      if (idx > 0) {
        map[line.substring(0, idx).trim()] = line.substring(idx + 1).trim();
      }
    }
    return _ParsedDoc(map, trimmed.substring(end + 4).trimLeft());
  }
}

class _ParsedDoc {
  const _ParsedDoc(this.frontmatter, this.body);
  final Map<String, String> frontmatter;
  final String body;
}
