mod agent_approval;
mod app_log;
mod agent_status;
mod config_transfer;
mod ente_auth;
mod everything;
mod file_icons;
mod file_shelf;
mod file_transfer;
mod holidays;
mod island;
mod llm;
mod legacy_migration;
mod release_flags;
mod messenger_activation;
mod notification_diagnostics;
mod mail;
mod message_sources;
mod network;
mod qq_notifications;
mod notification_capture;
mod telegram_notifications;
mod todo_reminders;
mod settings_window;
mod system;
mod translation;
mod tray;
mod office_im;
mod performance;
mod wechat_reminders;
mod web_search;
mod win32;

use tauri::WindowEvent;

/// Chains each module's `tauri_commands!` list into a single `generate_handler!`.
macro_rules! collect_commands {
    ([$($done:tt)*]) => {
        tauri::generate_handler![$($done)*]
    };
    ([$($done:tt)*] $module:ident $(; $rest:ident)*) => {
        $module::tauri_commands!(collect_commands [$($done)*] $($rest);*)
    };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if everything::run_query_worker() {
        return;
    }
    system::startup::note_launch();
    let mut context = tauri::generate_context!();
    let verification_identifier = notification_diagnostics::verification_identifier();
    let announce_on_lan = verification_identifier.is_none()
        || std::env::var_os("FLY_ISLAND_VERIFY_LAN").is_some_and(|value| value == "1");
    let debug_build = cfg!(debug_assertions);
    let isolated = debug_build || verification_identifier.is_some();
    // Migrate the old app-data roots before Tauri creates its first WebView; if that fails, stop
    // here rather than let Tauri create empty new ones (the next launch retries).
    // A verification instance already has its own roots and must leave real startup entries alone.
    if !isolated && !legacy_migration::run() {
        return;
    }
    if !isolated {
        agent_status::uninstall::handle_startup();
    }
    if let Some(identifier) = verification_identifier {
        context.config_mut().identifier = identifier;
    }
    if debug_build {
        for window in &mut context.config_mut().app.windows {
            if let Some(suffix) = window.title.strip_prefix("AI Native Island") {
                window.title = format!("AI Native Island (Dev){suffix}");
            }
        }
        if let Err(error) = win32::window::set_taskbar_app_id(&context.config().identifier) {
            eprintln!("failed to set development taskbar identity: {error}");
        }
    }
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !system::startup::is_startup_command(args.iter().skip(1)) {
                tray::on_relaunch(app);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(ente_auth::ipc())
        .on_window_event(|window, event| {
            if window.label() == "translation" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            if window.label() != island::WINDOW_LABEL {
                return;
            }

            if let WindowEvent::Moved(position) = event {
                island::record_dragged_position(*position);
            }

            // Native Acrylic/Region is intentionally not reapplied on DPI
            // changes. Liquid glass is rendered inside the island element.
        })
        .setup(move |app| {
            network::init(app.handle());
            config_transfer::prepare(app.handle());
            file_transfer::init(app.handle(), announce_on_lan);
            // First, so whatever goes wrong while the rest starts is in the log.
            app_log::init(app.handle());
            tray::build_tray(app)?;
            translation::init(app.handle());
            if let Err(error) = file_shelf::init(app.handle()) {
                eprintln!("failed to initialize the file shelf: {error}");
            }
            if let Err(error) = agent_approval::init(app.handle()) {
                eprintln!("failed to start the agent approval endpoint: {error}");
            }
            if let Err(error) = mail::init(app.handle()) {
                eprintln!("failed to initialize QQ mail: {error}");
            }
            notification_capture::init(app.handle());
            todo_reminders::init(app.handle());
            if let Err(error) = qq_notifications::init(app.handle()) {
                eprintln!("failed to initialize QQ notifications: {error}");
            }
            if let Err(error) = telegram_notifications::init(app.handle()) {
                eprintln!("failed to initialize Telegram notifications: {error}");
            }
            if let Err(error) = wechat_reminders::init(app.handle()) {
                eprintln!("failed to initialize WeChat reminders: {error}");
            }
            if let Err(error) = office_im::init(app.handle()) {
                eprintln!("failed to initialize office reminders: {error}");
            }
            if let Err(error) = notification_diagnostics::start(app.handle()) {
                eprintln!("failed to initialize notification diagnostics: {error}");
            }
            if let Ok(window) = island::main_window(app.handle()) {
                island::start_taskbar_tracking(window.clone());
                if let Err(error) = island::apply_stage_geometry(
                    &window,
                    island::IslandWindowState::default(),
                    false,
                ) {
                    eprintln!("failed to size and position island window: {error}");
                }
                // A transparent topmost window in Alt+Tab took the user's quick Alt+Tab after
                // hover focus made it the last active window (docs/investigations).
                if !window.hwnd().is_ok_and(win32::task_switcher::hide_from_task_switcher) {
                    eprintln!("failed to keep the island window out of Alt+Tab");
                }
                island::start_monitor_follow_loop(window.clone());
                island::start_cursor_passthrough_loop(window);
            }
            system::fullscreen::start(app.handle());
            agent_status::reply_marker::init();
            agent_status::workbuddy_connection::init(app.handle());
            if !isolated {
                agent_status::hook_migration::repair_legacy_hooks(app.handle());
                system::startup::repair_registration();
            }
            Ok(())
        })
        .invoke_handler(collect_commands!([]
            mail;
            message_sources;
            wechat_reminders;
            office_im;
            qq_notifications;
            file_shelf;
            telegram_notifications;
            todo_reminders;
            file_transfer;
            llm;
            web_search;
            everything;
            network;
            performance;
            island;
            system;
            agent_status;
            agent_approval;
            translation;
            settings_window
            ; tray
            ; app_log
            ; config_transfer
            ; holidays
            ; notification_capture
        ))
        .build(context)
        .map(|app| {
            app.run(|_handle, event| {
                // Hooks still waiting go back to the terminal rather than hit their timeout.
                if let tauri::RunEvent::Exit = event {
                    agent_approval::shutdown();
                    wechat_reminders::shutdown();
                    todo_reminders::shutdown();
                    file_transfer::shutdown();
                    performance::shutdown();
                }
            })
        });
    if let Err(error) = result {
        eprintln!("error while running AI Native Island: {error}");
        std::process::exit(1);
    }
}
