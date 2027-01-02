import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../bridge/models.dart';

/// Exact PC v1.4.0 project accent palette.
abstract final class FerroProjectColors {
  static const fb = Color(0xFF8B7CF6);
  static const web = Color(0xFF5EA8F5);
  static const home = Color(0xFFE0A943);
  static const jp = Color(0xFFE06C85);

  static Color fromHex(String? hex, {String? key}) {
    if (hex != null && hex.isNotEmpty) {
      final cleaned = hex.replaceAll('#', '');
      if (cleaned.length == 6) {
        final parsed = int.tryParse('FF$cleaned', radix: 16);
        if (parsed != null) return Color(parsed);
      }
    }
    switch ((key ?? '').toUpperCase()) {
      case 'FB':
        return fb;
      case 'WEB':
        return web;
      case 'HOME':
        return home;
      case 'JP':
        return jp;
      default:
        return fb;
    }
  }
}

@immutable
class FerroThemeTokens extends ThemeExtension<FerroThemeTokens> {
  const FerroThemeTokens({
    required this.mode,
    required this.isGlass,
    required this.isDark,
    required this.bgGradient,
    required this.navSurface,
    required this.panelSurface,
    required this.cardSurface,
    required this.sheetSurface,
    required this.border,
    required this.specularTop,
    required this.hairline,
    required this.textPrimary,
    required this.textSecondary,
    required this.textMuted,
    required this.accent,
    required this.onAccent,
    required this.accentSoft,
    required this.urgent,
    required this.high,
    required this.medium,
    required this.low,
    required this.success,
    required this.warning,
    required this.overdueBg,
    required this.overdueBorder,
    required this.overdueFg,
    required this.panelRadius,
    required this.cardRadius,
    required this.blurSigma,
  });

  final FerroThemeMode mode;
  final bool isGlass;
  final bool isDark;
  final List<Color> bgGradient;
  final Color navSurface;
  final Color panelSurface;
  final Color cardSurface;
  final Color sheetSurface;
  final Color border;
  final Color specularTop;
  final Color hairline;
  final Color textPrimary;
  final Color textSecondary;
  final Color textMuted;
  final Color accent;
  final Color onAccent;
  final Color accentSoft;
  final Color urgent;
  final Color high;
  final Color medium;
  final Color low;
  final Color success;
  final Color warning;
  final Color overdueBg;
  final Color overdueBorder;
  final Color overdueFg;
  final double panelRadius;
  final double cardRadius;
  final double blurSigma;

  Color priorityColor(String p) {
    switch (p.toLowerCase()) {
      case 'urgent':
        return urgent;
      case 'high':
        return high;
      case 'medium':
        return medium;
      case 'low':
        return low;
      default:
        return textMuted;
    }
  }

  TextStyle mono({
    double size = 12,
    FontWeight weight = FontWeight.w500,
    Color? color,
  }) =>
      TextStyle(
        fontFamily: 'JetBrainsMono',
        fontSize: size,
        fontWeight: weight,
        color: color ?? textSecondary,
        fontFeatures: const [FontFeature.tabularFigures()],
      );

  static const glassDark = FerroThemeTokens(
    mode: FerroThemeMode.glassDark,
    isGlass: true,
    isDark: true,
    bgGradient: [Color(0xFF0E2422), Color(0xFF122C29), Color(0xFF0D1E23)],
    navSurface: Color(0xC212161F), // rgba(18,22,31,0.76)
    panelSurface: Color(0xC212161F),
    cardSurface: Color(0xB8191E2A), // rgba(25,30,42,0.72)
    sheetSurface: Color(0xD612161F),
    border: Color(0x17FFFFFF), // rgba(255,255,255,0.09)
    specularTop: Color(0x26FFFFFF),
    hairline: Color(0x18FFFFFF),
    textPrimary: Color(0xFFEDF1F7),
    textSecondary: Color(0xFFB4BECE),
    textMuted: Color(0xFF7F8B9E),
    accent: Color(0xFF8EA5DC),
    onAccent: Color(0xFF0D1424),
    accentSoft: Color(0x2B8EA5DC),
    urgent: Color(0xFFE0706E),
    high: Color(0xFFDDA15E),
    medium: Color(0xFF8EA5DC),
    low: Color(0xFF7D9A8F),
    success: Color(0xFF68B88C),
    warning: Color(0xFFDDA15E),
    overdueBg: Color(0x24B84A47),
    overdueBorder: Color(0x3DE0706E),
    overdueFg: Color(0xFFF0B4B2),
    panelRadius: 18,
    cardRadius: 14,
    blurSigma: 20,
  );

  static const glassLight = FerroThemeTokens(
    mode: FerroThemeMode.glassLight,
    isGlass: true,
    isDark: false,
    bgGradient: [Color(0xFFE7EFEC), Color(0xFFDDE7E4), Color(0xFFE3ECE9)],
    navSurface: Color(0xC7FFFFFF), // rgba(255,255,255,0.78)
    panelSurface: Color(0xC7FFFFFF),
    cardSurface: Color(0xC2FFFFFF),
    sheetSurface: Color(0xE0F6F9F8),
    border: Color(0x170F1C1E), // rgba(15,28,30,0.09)
    specularTop: Color(0x99FFFFFF),
    hairline: Color(0x160F1C1E),
    textPrimary: Color(0xFF142023),
    textSecondary: Color(0xFF425256),
    textMuted: Color(0xFF6B7D82),
    accent: Color(0xFF485E99),
    onAccent: Color(0xFFFFFFFF),
    accentSoft: Color(0x1F485E99),
    urgent: Color(0xFFB84440),
    high: Color(0xFF9E621C),
    medium: Color(0xFF485E99),
    low: Color(0xFF3E7060),
    success: Color(0xFF287A4E),
    warning: Color(0xFF9E621C),
    overdueBg: Color(0x1AB84440),
    overdueBorder: Color(0x33B84440),
    overdueFg: Color(0xFF8C2D2A),
    panelRadius: 18,
    cardRadius: 14,
    blurSigma: 18,
  );

  static const m3Dark = FerroThemeTokens(
    mode: FerroThemeMode.m3Dark,
    isGlass: false,
    isDark: true,
    bgGradient: [Color(0xFF0E2422), Color(0xFF0E2422)],
    navSurface: Color(0xFF161A22),
    panelSurface: Color(0xFF1E222D),
    cardSurface: Color(0xFF262B38),
    sheetSurface: Color(0xFF1E222D),
    border: Color(0x14FFFFFF),
    specularTop: Color(0x00000000),
    hairline: Color(0x16FFFFFF),
    textPrimary: Color(0xFFEDF1F7),
    textSecondary: Color(0xFFB4BECE),
    textMuted: Color(0xFF7F8B9E),
    accent: Color(0xFF8EA5DC),
    onAccent: Color(0xFF0D1424),
    accentSoft: Color(0x2E8EA5DC),
    urgent: Color(0xFFE0706E),
    high: Color(0xFFDDA15E),
    medium: Color(0xFF8EA5DC),
    low: Color(0xFF7D9A8F),
    success: Color(0xFF68B88C),
    warning: Color(0xFFDDA15E),
    overdueBg: Color(0xFF322024),
    overdueBorder: Color(0x00000000),
    overdueFg: Color(0xFFF0B4B2),
    panelRadius: 16,
    cardRadius: 12,
    blurSigma: 0,
  );

  static const m3Light = FerroThemeTokens(
    mode: FerroThemeMode.m3Light,
    isGlass: false,
    isDark: false,
    bgGradient: [Color(0xFFF2F4F7), Color(0xFFF2F4F7)],
    navSurface: Color(0xFFE8EDF4),
    panelSurface: Color(0xFFFFFFFF),
    cardSurface: Color(0xFFF5F7FB),
    sheetSurface: Color(0xFFFFFFFF),
    border: Color(0x140F172A),
    specularTop: Color(0x00000000),
    hairline: Color(0x160F172A),
    textPrimary: Color(0xFF121826),
    textSecondary: Color(0xFF475569),
    textMuted: Color(0xFF64748B),
    accent: Color(0xFF485E99),
    onAccent: Color(0xFFFFFFFF),
    accentSoft: Color(0x1F485E99),
    urgent: Color(0xFFB84440),
    high: Color(0xFF9E621C),
    medium: Color(0xFF485E99),
    low: Color(0xFF3E7060),
    success: Color(0xFF287A4E),
    warning: Color(0xFF9E621C),
    overdueBg: Color(0xFFFDECEB),
    overdueBorder: Color(0x00000000),
    overdueFg: Color(0xFF8C2D2A),
    panelRadius: 16,
    cardRadius: 12,
    blurSigma: 0,
  );

  static FerroThemeTokens forMode(FerroThemeMode mode) {
    switch (mode) {
      case FerroThemeMode.glassDark:
        return glassDark;
      case FerroThemeMode.glassLight:
        return glassLight;
      case FerroThemeMode.m3Dark:
        return m3Dark;
      case FerroThemeMode.m3Light:
        return m3Light;
    }
  }

  @override
  FerroThemeTokens copyWith({Color? accent}) => this;

  @override
  FerroThemeTokens lerp(ThemeExtension<FerroThemeTokens>? other, double t) {
    if (other is! FerroThemeTokens) return this;
    return t < 0.5 ? this : other;
  }
}

ThemeData buildFerroTheme(FerroThemeMode mode) {
  final tokens = FerroThemeTokens.forMode(mode);
  final brightness = tokens.isDark ? Brightness.dark : Brightness.light;
  final baseText = ThemeData(brightness: brightness).textTheme.apply(
        fontFamily: 'BeVietnamPro',
        bodyColor: tokens.textPrimary,
        displayColor: tokens.textPrimary,
      );

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    fontFamily: 'BeVietnamPro',
    scaffoldBackgroundColor: tokens.bgGradient.first,
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: tokens.accent,
      onPrimary: tokens.onAccent,
      secondary: tokens.accent,
      onSecondary: tokens.onAccent,
      error: tokens.urgent,
      onError: Colors.white,
      surface: tokens.panelSurface,
      onSurface: tokens.textPrimary,
    ),
    textTheme: baseText,
    dividerColor: tokens.hairline,
    extensions: [tokens],
    iconTheme: IconThemeData(color: tokens.textSecondary, size: 19),
  );
}

extension FerroThemeX on BuildContext {
  FerroThemeTokens get ferro =>
      Theme.of(this).extension<FerroThemeTokens>() ?? FerroThemeTokens.glassDark;
}

final themeModeProvider =
    NotifierProvider<FerroThemeNotifier, FerroThemeMode>(FerroThemeNotifier.new);

class FerroThemeNotifier extends Notifier<FerroThemeMode> {
  @override
  FerroThemeMode build() => FerroThemeMode.glassDark;

  void setMode(FerroThemeMode next) => state = next;
}
