import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../bridge/models.dart';

class FerroStrings {
  const FerroStrings(this.locale);
  final AppLocale locale;

  bool get isVi => locale == AppLocale.vi;

  // Navigation
  String get navHome => isVi ? 'Trang chủ' : 'Home';
  String get navBoard => isVi ? 'Bảng' : 'Board';
  String get navDocs => isVi ? 'Tài liệu' : 'Docs';
  String get navFocus => isVi ? 'Tập trung' : 'Focus';
  String get navSettings => isVi ? 'Cài đặt LAN' : 'LAN Settings';

  // Greetings
  String greetingForHour(int hour) {
    if (isVi) {
      if (hour < 12) return 'Chào buổi sáng';
      if (hour < 18) return 'Chào buổi chiều';
      return 'Chào buổi tối';
    }
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }

  String get quickAddHint =>
      isVi ? 'Thêm nhanh công việc...' : 'Quick add task...';
  String get allProjects => isVi ? 'Tất cả' : 'All';
  String get overdue => isVi ? 'Quá hạn' : 'Overdue';
  String overdueBanner(int count) => isVi
      ? '$count việc quá hạn cần xử lý'
      : '$count overdue tasks need attention';
  String get top3Title =>
      isVi ? 'Top 3 Trọng tâm hôm nay' : 'Top 3 Focus Today';
  String get todaySection => isVi ? 'Hôm nay' : 'Today';
  String get upcomingSection => isVi ? 'Sắp tới' : 'Upcoming';
  String get focusAction => isVi ? 'Tập trung' : 'Focus';
  String get rhythm7Days => isVi ? 'Nhịp độ 7 ngày' : '7-Day Rhythm';
  String get todaySchedule => isVi ? 'Lịch trình hôm nay' : "Today's Schedule";
  String get focusClock => isVi ? 'Đồng hồ tập trung' : 'Focus Timer';
  String get projectsLabel => isVi ? 'DỰ ÁN' : 'PROJECTS';
  String get emptyTasks =>
      isVi ? 'Chưa có công việc nào ở đây.' : 'No tasks here yet.';

  // Lanes
  String laneLabel(String statusOrName) {
    final s = statusOrName.toLowerCase();
    if (!isVi) {
      switch (s) {
        case 'backlog':
          return 'Backlog';
        case 'todo':
        case 'to do':
          return 'To Do';
        case 'doing':
        case 'in progress':
          return 'In Progress';
        case 'review':
          return 'Review';
        case 'done':
          return 'Done';
        default:
          return statusOrName;
      }
    }
    switch (s) {
      case 'backlog':
        return 'Backlog';
      case 'todo':
      case 'to do':
        return 'Cần làm';
      case 'doing':
      case 'in progress':
        return 'Đang làm';
      case 'review':
        return 'Duyệt';
      case 'done':
        return 'Hoàn thành';
      default:
        return statusOrName;
    }
  }

  // Priority
  String priorityLabel(String p) {
    switch (p.toLowerCase()) {
      case 'urgent':
        return isVi ? 'Khẩn cấp' : 'Urgent';
      case 'high':
        return isVi ? 'Cao' : 'High';
      case 'medium':
        return isVi ? 'Trung bình' : 'Medium';
      case 'low':
        return isVi ? 'Thấp' : 'Low';
      default:
        return isVi ? 'Bình thường' : 'None';
    }
  }

  // Task detail
  String get taskDetail => isVi ? 'Chi tiết công việc' : 'Task Detail';
  String get statusLabel => isVi ? 'Trạng thái' : 'Status';
  String get priorityTitle => isVi ? 'Độ ưu tiên' : 'Priority';
  String get dueDateLabel => isVi ? 'Hạn chót' : 'Due Date';
  String get notesLabel => isVi ? 'Ghi chú' : 'Notes';
  String get notesHint =>
      isVi ? 'Thêm ghi chú hoặc mã [[FB-12]]...' : 'Add notes or [[FB-12]] refs...';
  String get attachmentsLabel => isVi ? 'Tệp đính kèm (WebP Lazy)' : 'Attachments (WebP Lazy)';
  String get downloadBlob => isVi ? 'Tải ảnh (SHA-256)' : 'Download (SHA-256)';
  String get moveToColumn => isVi ? 'Chuyển cột' : 'Move column';
  String get deleteTask => isVi ? 'Xóa (Tombstone)' : 'Delete (Tombstone)';
  String get save => isVi ? 'Lưu' : 'Save';
  String get close => isVi ? 'Đóng' : 'Close';

  // Docs
  String get docsTitle => isVi ? 'Tài liệu (.md)' : 'Docs Hub (.md)';
  String get editMode => isVi ? 'Sửa nhanh' : 'Quick Edit';
  String get previewMode => isVi ? 'Xem trước' : 'Preview';
  String get frontmatter => isVi ? 'Thuộc tính' : 'Frontmatter';

  // Pomodoro
  String get phaseFocus => isVi ? 'Tập trung' : 'Focus';
  String get phaseShortBreak => isVi ? 'Nghỉ ngắn' : 'Short Break';
  String get phaseLongBreak => isVi ? 'Nghỉ dài' : 'Long Break';
  String get start => isVi ? 'Bắt đầu' : 'Start';
  String get pause => isVi ? 'Tạm dừng' : 'Pause';
  String get resume => isVi ? 'Tiếp tục' : 'Resume';
  String get reset => isVi ? 'Đặt lại' : 'Reset';
  String get complete => isVi ? 'Hoàn tất' : 'Complete';
  String get completedToday => isVi ? 'Phiên hôm nay' : 'Sessions today';

  // Pet Chat
  String get petTitle => isVi ? 'Ferro Pet' : 'Ferro Pet';
  String get petSubtitle => isVi ? 'Cầu nối MCP & BYOK AI' : 'MCP Bridge & BYOK AI';
  String get petInputHint => isVi
      ? 'Nhắn cho Ferro hoặc gõ /task ...'
      : 'Message Ferro or type /task ...';
  String get approve => isVi ? 'Duyệt' : 'Approve';
  String get decline => isVi ? 'Bỏ qua' : 'Dismiss';
  String get resolved => isVi ? 'Đã phản hồi' : 'Responded';

  // LAN Sync & Settings
  String get syncOffline => isVi ? 'Ngoại tuyến' : 'Offline';
  String syncQueued(int n) =>
      isVi ? 'HLC Op-Log: $n chờ' : 'HLC Op-Log: $n pending';
  String get scanQrTitle => isVi ? 'Quét QR ghép đôi PC Hub' : 'Scan PC Hub Pairing QR';
  String get scanLan => isVi ? 'Quét mDNS' : 'Scan mDNS';
  String get manualConnect => isVi ? 'Nhập IP:Port thủ công' : 'Manual IP:Port fallback';
  String get connect => isVi ? 'Kết nối' : 'Connect';
  String get disconnect => isVi ? 'Ngắt kết nối' : 'Disconnect';
  String get syncNow => isVi ? 'Đồng bộ ngay' : 'Sync now';
  String get selectVaults => isVi ? 'Chọn Vault đồng bộ (ACL)' : 'Select Vaults (ACL)';
  String get themeTitle => isVi ? 'Giao diện (4 tổ hợp)' : 'Theme (4 presets)';
  String get languageTitle => isVi ? 'Ngôn ngữ' : 'Language';
  String get byokTitle => isVi ? 'BYOK API (Keystore)' : 'BYOK API (Keystore)';
  String get switchVault => isVi ? 'Chuyển Vault' : 'Switch Vault';
}

final localeProvider = NotifierProvider<LocaleNotifier, AppLocale>(LocaleNotifier.new);

class LocaleNotifier extends Notifier<AppLocale> {
  @override
  AppLocale build() => AppLocale.vi;

  void setLocale(AppLocale next) => state = next;
  void toggle() => state = state == AppLocale.vi ? AppLocale.en : AppLocale.vi;
}

final stringsProvider = Provider<FerroStrings>((ref) {
  return FerroStrings(ref.watch(localeProvider));
});
