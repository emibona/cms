// `laravel::db::migrations!` reads `database/migrations` at compile time, and `laravel::embed!` the
// translations in `lang`: a new or changed file rebuilds the crate.
fn main() {
    println!("cargo::rerun-if-changed=database/migrations");
    println!("cargo::rerun-if-changed=lang");
}
