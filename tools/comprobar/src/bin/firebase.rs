//! Comprueba que el proyecto de Firebase de verdad está listo para el recetario compartido,
//! sin escribir nada: inicia sesión anónima y prueba las reglas de Firestore.
//!
//!     cargo run --release --bin firebase
//!
//! Usa el curl de Windows para las peticiones HTTPS (así no hace falta ninguna dependencia).

use std::process::Command;

fn campo(texto: &str, nombre: &str) -> Option<String> {
    // Lee `nombre: '…'` de firebase-config.js o `"nombre": "…"` de una respuesta JSON.
    for patron in [format!("{nombre}: '"), format!("\"{nombre}\": \"")] {
        if let Some(i) = texto.find(&patron) {
            let resto = &texto[i + patron.len()..];
            let fin = resto.find(['\'', '"'])?;
            return Some(resto[..fin].to_string());
        }
    }
    None
}

/// Devuelve (código HTTP, cuerpo).
fn curl(args: &[&str]) -> (u16, String) {
    let out = Command::new("curl")
        .args(["-s", "-w", "\n%{http_code}"])
        .args(args)
        .output()
        .expect("no se puede ejecutar curl");
    let texto = String::from_utf8_lossy(&out.stdout).to_string();
    let (cuerpo, codigo) = texto.rsplit_once('\n').unwrap_or(("", "0"));
    (codigo.trim().parse().unwrap_or(0), cuerpo.to_string())
}

fn main() {
    let raiz = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..");
    let cfg = std::fs::read_to_string(raiz.join("firebase-config.js")).expect("falta firebase-config.js");
    // Los datos de verdad van después de la asignación (antes hay un ejemplo en el comentario).
    let cfg = cfg.rsplit_once("window.FIREBASE_CONFIG = {").map(|(_, r)| r.to_string()).unwrap_or_default();
    let (Some(key), Some(proyecto)) = (campo(&cfg, "apiKey"), campo(&cfg, "projectId")) else {
        println!("✗ firebase-config.js no tiene apiKey y projectId (¿sigue en null?)");
        std::process::exit(1);
    };
    println!("Proyecto: {proyecto}\n");
    let mut fallos = 0;

    // 1. Sesión anónima
    let url = format!("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key={key}");
    let (codigo, cuerpo) = curl(&["-X", "POST", "-H", "Content-Type: application/json", "-d", "{\"returnSecureToken\":true}", &url]);
    let Some(token) = campo(&cuerpo, "idToken").filter(|_| codigo == 200) else {
        let causa = if cuerpo.contains("ADMIN_ONLY_OPERATION") || cuerpo.contains("OPERATION_NOT_ALLOWED") {
            "el acceso «Anónimo» no está activado (Authentication › Método de acceso)".to_string()
        } else if cuerpo.contains("CONFIGURATION_NOT_FOUND") {
            "Authentication no está activado en el proyecto (Authentication › Comenzar)".to_string()
        } else {
            format!("HTTP {codigo}: {}", cuerpo.lines().take(6).collect::<Vec<_>>().join(" "))
        };
        println!("✗ Sesión anónima: {causa}");
        std::process::exit(1);
    };
    println!("✓ Sesión anónima");

    let base = format!("https://firestore.googleapis.com/v1/projects/{proyecto}/databases/(default)/documents");
    let auth = format!("Authorization: Bearer {token}");

    // 2. Consultar un recetario concreto (que no existe): las reglas lo permiten → 404.
    let (codigo, cuerpo) = curl(&["-H", &auth, &format!("{base}/familias/ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ")]);
    match codigo {
        404 if cuerpo.contains("database") && cuerpo.contains("does not exist") => {
            println!("✗ Firestore: la base de datos no está creada (Firestore Database › Crear base de datos)");
            fallos += 1;
        }
        404 => println!("✓ Comprobar un código de recetario (no existe, como debe ser)"),
        403 => {
            println!("✗ Comprobar un código: permiso denegado → faltan por publicar las reglas de firestore.rules");
            fallos += 1;
        }
        _ => {
            println!("✗ Comprobar un código: HTTP {codigo} {}", cuerpo.lines().take(4).collect::<Vec<_>>().join(" "));
            fallos += 1;
        }
    }

    // 3. Listar todos los recetarios: las reglas lo prohíben → 403.
    let (codigo, _) = curl(&["-H", &auth, &format!("{base}/familias")]);
    if codigo == 403 {
        println!("✓ Nadie puede ver la lista de recetarios");
    } else {
        println!("✗ Listar recetarios devolvió HTTP {codigo} (debería estar prohibido: revisa las reglas)");
        fallos += 1;
    }

    // 4. Sin sesión no se puede leer nada.
    let (codigo, _) = curl(&[&format!("{base}/familias/ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ")]);
    if codigo == 403 {
        println!("✓ Sin sesión no se puede leer nada");
    } else {
        println!("✗ Sin sesión devolvió HTTP {codigo} (debería estar prohibido)");
        fallos += 1;
    }

    println!();
    if fallos == 0 {
        println!("Firebase está listo para el recetario compartido.");
    } else {
        println!("{fallos} cosa(s) por arreglar.");
        std::process::exit(1);
    }
}
