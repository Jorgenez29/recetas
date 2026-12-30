//! Comprueba en tiempo real que «Hacer foto» lee el texto de una foto con el lector de la app (ocr/).
//!
//!     cargo run --release --bin foto
//!
//! Sirve la carpeta de la app en un puerto propio, abre Edge sin ventana (y sin «adelantar el reloj»,
//! porque el lector necesita tiempo de verdad), dibuja una receta en una imagen, la lee
//! con `readRecipePhoto` y la página devuelve el texto a este programa.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc;
use std::time::{Duration, Instant};

const PAGE: &str = r#"<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"></head><body>
<script src="/foto-receta.js"></script>
<script>
const c = document.createElement('canvas'); c.width = 1000; c.height = 640;
const x = c.getContext('2d'); x.fillStyle = '#fbf6ea'; x.fillRect(0, 0, 1000, 640); x.fillStyle = '#1a1a1a';
x.font = 'bold 48px Georgia'; x.fillText('Tortilla de patatas', 50, 90);
x.font = '36px Georgia';
['Ingredientes', '6 huevos', '700 g de patatas', '1 cebolla', 'Preparación', '1. Pela las patatas y fríelas.', '2. Bate los huevos y cuaja la tortilla.']
  .forEach((t, i) => x.fillText(t, 50, 160 + i * 62));
const t0 = performance.now();
readRecipePhoto(c, (t, f) => {})
  .then((text) => fetch('/fin', { method: 'POST', body: `${Math.round(performance.now() - t0)}\n${text}` }))
  .catch((e) => fetch('/fin', { method: 'POST', body: `0\nERROR ${e && e.message}` }));
</script></body></html>"#;

fn content_type(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css",
        "wasm" => "application/wasm",
        "json" | "webmanifest" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn handle(mut s: TcpStream, root: &Path, tx: &mpsc::Sender<String>) {
    let mut r = BufReader::new(s.try_clone().unwrap());
    let mut first = String::new();
    if r.read_line(&mut first).is_err() {
        return;
    }
    let mut len = 0usize;
    loop {
        let mut h = String::new();
        if r.read_line(&mut h).unwrap_or(0) == 0 || h == "\r\n" {
            break;
        }
        if let Some(v) = h.to_ascii_lowercase().strip_prefix("content-length:") {
            len = v.trim().parse().unwrap_or(0);
        }
    }
    let mut parts = first.split_whitespace();
    let (method, path) = (parts.next().unwrap_or(""), parts.next().unwrap_or("/"));
    let path = path.split('?').next().unwrap_or("/");
    let reply = |s: &mut TcpStream, code: &str, ct: &str, body: &[u8]| {
        let _ = write!(s, "HTTP/1.1 {code}\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
        let _ = s.write_all(body);
    };
    if method == "POST" && path == "/fin" {
        let mut body = vec![0; len];
        let _ = r.read_exact(&mut body);
        reply(&mut s, "200 OK", "text/plain", b"ok");
        let _ = tx.send(String::from_utf8_lossy(&body).into_owned());
        return;
    }
    if path == "/__prueba-foto.html" {
        reply(&mut s, "200 OK", "text/html; charset=utf-8", PAGE.as_bytes());
        return;
    }
    let rel = path.trim_start_matches('/');
    let file: PathBuf = root.join(if rel.is_empty() { "index.html" } else { rel });
    if !file.starts_with(root) || rel.contains("..") {
        reply(&mut s, "403 Forbidden", "text/plain", b"no");
        return;
    }
    match std::fs::read(&file) {
        Ok(bytes) => reply(&mut s, "200 OK", content_type(&file), &bytes),
        Err(_) => reply(&mut s, "404 Not Found", "text/plain", b"no existe"),
    }
}

fn find_edge() -> PathBuf {
    for base in [std::env::var("ProgramFiles(x86)").unwrap_or_default(), std::env::var("ProgramFiles").unwrap_or_default()] {
        let p = Path::new(&base).join("Microsoft/Edge/Application/msedge.exe");
        if p.exists() {
            return p;
        }
    }
    panic!("no encuentro Edge");
}

fn main() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").canonicalize().unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let (tx, rx) = mpsc::channel();
    {
        let root = root.clone();
        std::thread::spawn(move || {
            for s in listener.incoming().flatten() {
                let (root, tx) = (root.clone(), tx.clone());
                std::thread::spawn(move || handle(s, &root, &tx));
            }
        });
    }

    let profile = std::env::temp_dir().join("recetas-comprobar-foto");
    let _ = std::fs::remove_dir_all(&profile);
    let started = Instant::now();
    let mut edge = Command::new(find_edge())
        .args(["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0"])
        .arg(format!("--user-data-dir={}", profile.display()))
        .arg(format!("http://127.0.0.1:{port}/__prueba-foto.html"))
        .spawn()
        .expect("no se pudo abrir Edge");

    let got = rx.recv_timeout(Duration::from_secs(90));
    let _ = edge.kill();
    let _ = edge.wait();
    let Ok(msg) = got else {
        println!("✗ La página no devolvió nada en 90 s");
        std::process::exit(1);
    };
    let (ms, text) = msg.split_once('\n').unwrap_or(("0", &msg));
    println!("Texto leído ({ms} ms de lectura, {:.1} s en total):\n---\n{text}\n---", started.elapsed().as_secs_f32());
    let want = ["Tortilla de patatas", "Ingredientes", "6 huevos", "700 g de patatas", "1 cebolla", "Preparación", "Pela las patatas", "Bate los huevos"];
    let missing: Vec<_> = want.iter().filter(|w| !text.contains(*w)).collect();
    if text.starts_with("ERROR") || !missing.is_empty() {
        println!("✗ No ha leído: {missing:?}");
        std::process::exit(1);
    }
    println!("✓ Ha leído bien la receta de la foto");
}
