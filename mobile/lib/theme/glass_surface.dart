import 'dart:ui';
import 'package:flutter/material.dart';
import 'ferro_theme.dart';

/// Performance-safe surface honoring Guardrail #1:
/// - `useRealBlur: true` is reserved ONLY for floating chrome (bottom nav, top bar, sheets/popovers).
/// - Scrolling cards ALWAYS pass `useRealBlur: false` (translucent fill + 1px border + specular top line)
///   so Impeller holds a locked 120fps on mid-range Android hardware.
class FerroSurface extends StatelessWidget {
  const FerroSurface({
    super.key,
    required this.child,
    this.color,
    this.radius,
    this.padding,
    this.borderColor,
    this.useRealBlur = false,
    this.showSpecular = true,
  });

  final Widget child;
  final Color? color;
  final double? radius;
  final EdgeInsetsGeometry? padding;
  final Color? borderColor;
  final bool useRealBlur;
  final bool showSpecular;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final r = BorderRadius.circular(radius ?? t.cardRadius);
    final fill = color ?? t.cardSurface;
    final rim = borderColor ?? t.border;

    final inner = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: fill,
        borderRadius: r,
        border: Border.all(color: rim, width: t.isGlass ? 1.0 : 0.8),
        gradient: (t.isGlass && showSpecular)
            ? LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  Color.alphaBlend(t.specularTop.withValues(alpha: t.isDark ? 0.08 : 0.25), fill),
                  fill,
                ],
                stops: const [0.0, 0.22],
              )
            : null,
      ),
      child: child,
    );

    if (useRealBlur && t.isGlass && t.blurSigma > 0) {
      return ClipRRect(
        borderRadius: r,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: t.blurSigma, sigmaY: t.blurSigma),
          child: inner,
        ),
      );
    }
    return ClipRRect(borderRadius: r, child: inner);
  }
}

/// Matte ivory robot companion avatar with dark glass visor and gentle blinking cyan eyes (zero glow).
class FerroPetAvatar extends StatefulWidget {
  const FerroPetAvatar({super.key, this.size = 38, this.hasPendingAsk = false});

  final double size;
  final bool hasPendingAsk;

  @override
  State<FerroPetAvatar> createState() => _FerroPetAvatarState();
}

class _FerroPetAvatarState extends State<FerroPetAvatar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _blink = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 3600),
  )..repeat();

  @override
  void dispose() {
    _blink.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          AnimatedBuilder(
            animation: _blink,
            builder: (context, _) {
              final v = _blink.value;
              final closed = v > 0.94 && v < 0.985;
              return CustomPaint(
                size: Size.square(widget.size),
                painter: _FerroPetPainter(closed: closed),
              );
            },
          ),
          if (widget.hasPendingAsk)
            Positioned(
              right: 0,
              top: 0,
              child: Container(
                width: widget.size * 0.28,
                height: widget.size * 0.28,
                decoration: BoxDecoration(
                  color: t.accent,
                  shape: BoxShape.circle,
                  border: Border.all(color: t.navSurface, width: 1.5),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _FerroPetPainter extends CustomPainter {
  _FerroPetPainter({required this.closed});
  final bool closed;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;

    // Ivory robot head shell
    final shellRect = RRect.fromRectAndRadius(
      Rect.fromLTWH(w * 0.08, h * 0.14, w * 0.84, h * 0.76),
      Radius.circular(w * 0.30),
    );
    canvas.drawRRect(shellRect, Paint()..color = const Color(0xFFF3F2EC));
    canvas.drawRRect(
      shellRect,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.2
        ..color = const Color(0x330F172A),
    );

    // Subtle antenna knob
    canvas.drawLine(
      Offset(w * 0.5, h * 0.14),
      Offset(w * 0.5, h * 0.07),
      Paint()
        ..color = const Color(0xFF9EA6B2)
        ..strokeWidth = 1.5
        ..strokeCap = StrokeCap.round,
    );
    canvas.drawCircle(
      Offset(w * 0.5, h * 0.06),
      w * 0.055,
      Paint()..color = const Color(0xFF8EA5DC),
    );

    // Dark glass visor
    final visorRect = RRect.fromRectAndRadius(
      Rect.fromLTWH(w * 0.19, h * 0.31, w * 0.62, h * 0.38),
      Radius.circular(w * 0.16),
    );
    canvas.drawRRect(visorRect, Paint()..color = const Color(0xFF141B24));

    // Cyan eyes (no glow)
    final eyePaint = Paint()..color = const Color(0xFF6DD3E0);
    if (closed) {
      final linePaint = Paint()
        ..color = const Color(0xFF6DD3E0)
        ..strokeWidth = w * 0.065
        ..strokeCap = StrokeCap.round;
      canvas.drawLine(Offset(w * 0.31, h * 0.50), Offset(w * 0.43, h * 0.50), linePaint);
      canvas.drawLine(Offset(w * 0.57, h * 0.50), Offset(w * 0.69, h * 0.50), linePaint);
    } else {
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(center: Offset(w * 0.37, h * 0.50), width: w * 0.11, height: h * 0.15),
          Radius.circular(w * 0.05),
        ),
        eyePaint,
      );
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(center: Offset(w * 0.63, h * 0.50), width: w * 0.11, height: h * 0.15),
          Radius.circular(w * 0.05),
        ),
        eyePaint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _FerroPetPainter oldDelegate) =>
      oldDelegate.closed != closed;
}

/// Thin wrapper providing the Forest-Pine / Mist-Sage / Slate background canvas.
class FerroBackdrop extends StatelessWidget {
  const FerroBackdrop({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: t.bgGradient,
        ),
      ),
      child: child,
    );
  }
}
