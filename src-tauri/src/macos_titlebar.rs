//! macOS 红绿灯：窗口用 Overlay 标题栏（tauri.macos.conf.json），系统按钮叠在自绘工具栏上。
//! 默认位置是按 28px 高的系统标题栏摆的，这里把它们挪到 40px 工具栏的垂直中线上。
//! AppKit 在窗口显示、缩放、切换焦点时会把按钮复位，所以这些时机都要重新摆一次。
//! （tauri 配置里的 trafficLightPosition 只在 webview 重绘时生效，被复位后不会自己回来。）

use objc2_app_kit::{NSWindow, NSWindowButton, NSWindowStyleMask};
use tauri::{WebviewWindow, WindowEvent};

/// 和 styles.css 里的 --toolbar-h 保持一致
const TOOLBAR_HEIGHT: f64 = 40.0;
/// 关闭按钮离窗口左边的距离
const LEFT_INSET: f64 = 16.0;

pub fn install(window: &WebviewWindow) {
    layout(window);
    let handle = window.clone();
    window.on_window_event(move |event| {
        if matches!(
            event,
            WindowEvent::Resized(_) | WindowEvent::Focused(_) | WindowEvent::ThemeChanged(_) | WindowEvent::ScaleFactorChanged { .. }
        ) {
            layout(&handle);
        }
    });
}

fn layout(window: &WebviewWindow) {
    let handle = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(ptr) = handle.ns_window() else { return };
        // SAFETY: ns_window() 返回的就是这个窗口的 NSWindow，且此处在主线程
        let ns_window = unsafe { &*(ptr as *const NSWindow) };
        unsafe { position_buttons(ns_window) };
    });
}

unsafe fn position_buttons(window: &NSWindow) {
    // 全屏时红绿灯跟着系统的下拉标题栏走，不要动
    if window.styleMask().contains(NSWindowStyleMask::FullScreen) {
        return;
    }
    let buttons: Vec<_> = [
        NSWindowButton::CloseButton,
        NSWindowButton::MiniaturizeButton,
        NSWindowButton::ZoomButton,
    ]
    .into_iter()
    .filter_map(|kind| window.standardWindowButton(kind))
    .collect();
    let Some(close) = buttons.first() else { return };
    let Some(container) = close.superview().and_then(|v| v.superview()) else { return };

    // 标题栏容器撑到工具栏高度，按钮所在的视图会跟着自动缩放
    let mut container_rect = container.frame();
    container_rect.size.height = TOOLBAR_HEIGHT;
    container_rect.origin.y = window.frame().size.height - TOOLBAR_HEIGHT;
    container.setFrame(container_rect);

    let spacing = match buttons.get(1) {
        Some(next) => next.frame().origin.x - close.frame().origin.x,
        None => 20.0,
    };
    let Some(parent_height) = close.superview().map(|v| v.frame().size.height) else { return };
    for (i, button) in buttons.iter().enumerate() {
        let mut origin = button.frame().origin;
        origin.x = LEFT_INSET + i as f64 * spacing;
        origin.y = ((parent_height - button.frame().size.height) / 2.0).round();
        button.setFrameOrigin(origin);
    }
}
