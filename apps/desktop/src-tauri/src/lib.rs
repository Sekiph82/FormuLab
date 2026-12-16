// FormuLab — Tauri 2 entry. Hosts the React frontend and supervises the
// bundled OpenCode sidecar (isolated config/data + dedicated port; killed on exit).
mod admin;
mod artifact_file;
mod attachments;
mod auth;
mod authz;
mod automatic_backup;
mod backup;
mod data_location_manager;
mod data_root;
mod debug_log;
mod diagnostics;
mod formulation;
mod formulation_advanced;
mod formulation_v2;
mod formulations;
mod masterdata;
mod mfa;
mod pubchem;
mod server_client;
mod enterprise;
mod patents;
mod materials;
mod migration;
mod git_snapshot;
mod identity;
mod compute;
mod connector_sqlite;
mod credential_store;
mod network_admission;
mod supplier_document_store;
mod jupyter;
mod kernel;
mod large_file;
mod modal;
mod preview_server;
mod provenance;
mod role_policy;
mod runs;
mod runs_index;
mod workflow_gates;
mod workspace;
mod tools;
#[cfg(target_os = "macos")]
mod macos;
mod updates;
mod uv;

use jupyter::JupyterState;
use kernel::KernelState;
use preview_server::PreviewState;
use provenance::ProvenanceState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Single instance MUST be the first plugin. A second launch (or a reinstall
        // while the app is still running) focuses the existing window instead of
        // starting a second OpenCode on the same data dir (which deadlocks the DB).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .manage(KernelState::default())
        .manage(JupyterState::default())
        .manage(PreviewState::default())
        .manage(ProvenanceState::default())
        .manage(runs::RunState::default())
        .manage(formulation_advanced::AdvancedOptimizerState::default())
        .manage(backup::BackupState::default())
        .manage(diagnostics::AppStartTime::now())
        // The transparent + vibrancy window loses tao's traffic-light inset on
        // some machines (tao only re-applies it from drawRect). Re-pin on the
        // events that cover launch, resize, and the in-app theme switch.
        .on_window_event(|_window, _event| {
            #[cfg(target_os = "macos")]
            if matches!(
                _event,
                tauri::WindowEvent::Focused(true)
                    | tauri::WindowEvent::Resized(_)
                    | tauri::WindowEvent::ThemeChanged(_)
            ) {
                macos::reapply_traffic_light_inset(_window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            auth::bootstrap_status,
            auth::bootstrap_create_administrator,
            auth::login,
            mfa::mfa_status,
            mfa::mfa_begin_enrollment,
            mfa::mfa_confirm_enrollment,
            mfa::mfa_disable,
            pubchem::pubchem_lookup_cas,
            server_client::server_client_status,
            enterprise::enterprise_config,
            server_client::server_client_configure,
            server_client::server_client_sign_in,
            server_client::server_client_sign_in_company,
            server_client::server_client_sign_out,
            server_client::server_client_submit_job,
            server_client::server_client_queue_record,
            server_client::server_client_queue_erp_command,
            server_client::server_client_read_erp,
            server_client::server_client_erp_commands,
            server_client::server_client_release_formula,
            server_client::server_client_releases,
            server_client::server_client_migrate,
            server_client::server_client_migration_rollback,
            server_client::server_client_flush,
            server_client::server_client_read_collection,
            patents::europepmc_patent_search,
            auth::logout,
            auth::current_session,
            auth::session_alive,
            auth::change_own_password,
            workspace::workspace_path,
            workspace::workspace_base,
            workspace::set_workspace_base,
            workspace::open_workspace_base,
            workspace::pick_folder,
            workspace::pick_file,
            connector_sqlite::connector_sqlite_list_tables,
            connector_sqlite::connector_sqlite_describe_table,
            connector_sqlite::connector_sqlite_read_page,
            credential_store::store_connector_credential,
            credential_store::delete_connector_credential,
            jupyter::jupyter_status,
            jupyter::setup_jupyter,
            jupyter::start_jupyter,
            kernel::kernel_execute,
            kernel::kernel_reset,
            kernel::python_interpreter,
            kernel::set_python_path,
            formulation::run_formulation_optimize,
            formulation_advanced::run_advanced_formulation_optimize,
            formulation_advanced::cancel_advanced_formulation_optimize,
            formulation_v2::generate_formulation,
            formulation_v2::list_sessions,
            formulation_v2::read_session,
            formulation_v2::delete_session,
            materials::import_materials,
            materials::list_materials,
            formulations::list_formulations,
            formulations::read_formulation,
            formulations::save_formulation,
            formulations::save_formulation_version,
            formulations::delete_formulation,
            formulations::read_formulation_draft,
            formulations::save_formulation_draft,
            formulations::discard_formulation_draft,
            formulations::save_approval_record,
            formulations::list_approval_records,
            formulations::append_audit_event,
            formulations::read_audit_log,
            attachments::copy_attachment_into_project,
            attachments::open_attachment,
            masterdata::list_master_records,
            masterdata::upsert_master_records,
            masterdata::append_supplier_document_acquisitions,
            masterdata::append_reference_formulations,
            masterdata::append_reference_formulation_review,
            masterdata::append_reference_formulation_normalization,
            masterdata::append_reference_formulation_normalizations,
            supplier_document_store::store_supplier_document_pdf,
            supplier_document_store::open_supplier_document_pdf,
            supplier_document_store::read_supplier_document_pdf,
            supplier_document_store::read_supplier_document_reader_output,
            masterdata::append_supplier_sds_product_evidence,
            masterdata::append_supplier_product_evidence,
            masterdata::append_supplier_product_claim_review,
            masterdata::append_identity_field_review,
            masterdata::delete_master_record,
            masterdata::backup_master_collection,
            masterdata::list_master_collections,
            masterdata::write_master_collection_raw,
            artifact_file::read_artifact,
            artifact_file::open_path,
            artifact_file::reveal_path,
            artifact_file::absolute_path,
            artifact_file::resolve_artifact,
            artifact_file::save_text_file,
            artifact_file::save_binary_file,
            artifact_file::open_url,
            artifact_file::add_text_to_workspace,
            artifact_file::list_notebooks,
            artifact_file::list_dir,
            artifact_file::write_workspace_file,
            provenance::record_provenance,
            provenance::list_provenance,
            provenance::read_env_lockfile,
            runs::record_run,
            runs::list_runs,
            runs::read_run_log,
            runs_index::query_runs_cmd,
            compute::list_ssh_hosts,
            compute::compute_machines,
            compute::add_compute_machine,
            compute::remove_compute_machine,
            compute::compute_probe,
            compute::compute_jobs,
            compute::compute_cancel,
            modal::modal_status,
            preview_server::preview_url,
            large_file::probe_large_file,
            tools::detect_tools,
            updates::check_for_update,
            debug_log::log_debug,
            backup::create_backup,
            backup::cancel_backup,
            backup::pick_backup_destination,
            backup::inspect_backup,
            backup::restore_backup,
            backup::cancel_restore,
            backup::verify_backup,
            automatic_backup::read_automatic_backup_state,
            automatic_backup::write_automatic_backup_config,
            automatic_backup::run_automatic_backup,
            automatic_backup::apply_pre_migration_retention,
            automatic_backup::open_automatic_backup_destination,
            migration::read_schema_meta,
            migration::write_schema_meta,
            migration::check_schema_compatibility,
            migration::append_migration_journal,
            migration::read_migration_journal,
            migration::create_pre_migration_backup,
            data_root::active_data_root_status,
            data_root::open_active_data_root,
            data_location_manager::validate_data_move_destination,
            data_location_manager::move_data_location,
            data_location_manager::cancel_data_move,
            data_location_manager::use_existing_data_location,
            data_location_manager::restore_default_data_location,
            data_location_manager::check_interrupted_data_move,
            data_location_manager::resume_interrupted_data_move,
            data_location_manager::cleanup_old_data_location,
            diagnostics::diagnostics_summary,
            diagnostics::export_support_bundle,
            diagnostics::pick_support_bundle_destination,
            diagnostics::open_log_folder,
            workflow_gates::submit_workflow_gate,
            workflow_gates::decide_workflow_gate,
            workflow_gates::read_workflow_gate,
            admin::list_administered_users,
            admin::create_administered_user,
            admin::update_administered_user_profile,
            admin::change_administered_user_role,
            admin::set_administered_user_account_status,
            admin::reset_administered_user_password,
            admin::read_security_audit_history
        ])
        .build(tauri::generate_context!())
        .expect("error while building FormuLab")
        .run(|app, event| {
            // Clean up on exit. macOS Cmd+Q / Quit terminates via RunEvent::Exit
            // (ExitRequested is not always delivered), so handle BOTH — otherwise
            // the OpenCode sidecar / kernel / Jupyter orphan on every quit. The
            // cleanup is idempotent, so running on both is safe.
            if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
                kernel::kill_kernel(&app.state::<KernelState>());
                jupyter::kill_jupyter(&app.state::<JupyterState>());
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn webview_csp_stays_enforced() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = &conf["app"]["security"]["csp"];
        assert!(csp.is_object(), "the webview must ship with a Content Security Policy");
        for directive in ["script-src", "connect-src"] {
            let value = csp[directive].as_str().unwrap_or_default();
            assert!(!value.contains("'unsafe-eval'") && !value.contains('*'), "{directive} was widened: {value}");
        }
    }
}
