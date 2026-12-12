//! The `sentinel` command. All logic lives in the library so it can be tested.

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = sentinel_cli::run(
        &args,
        &mut std::io::stdout().lock(),
        &mut std::io::stderr().lock(),
    );
    std::process::exit(code);
}
