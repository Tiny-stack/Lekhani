// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // An AI agent starts the program this way, with its own pipes, and no window opens.
    if args.get(1).map(String::as_str) == Some("--mcp") {
        match args.get(2) {
            Some(folder) => std::process::exit(lekhani_lib::run_mcp(std::path::Path::new(folder))),
            None => {
                eprintln!("Usage: lekhani --mcp <book folder>");
                std::process::exit(2);
            }
        }
    }
    lekhani_lib::run()
}
