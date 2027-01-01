//! Comprobador de la app de recetas.
//!
//! Sirve la carpeta de la app con un servidor propio, la abre en Edge sin ventana
//! (un perfil limpio por escenario), repite lo que haría una persona (tocar, escribir…)
//! y comprueba el resultado. También puede sacar capturas.
//!
//! Uso:  cargo run --release                 todos los escenarios
//!       cargo run --release -- ficha cocina  solo esos
//!       cargo run --release -- --capturas    además, guarda capturas en tools/comprobar/capturas

use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::Instant;

/* ---------- Escenarios ---------- */

enum Expect {
    Eq(&'static str),
    Has(&'static str),
}

struct Probe {
    label: &'static str,
    js: &'static str,
    expect: Expect,
}

struct Scenario {
    name: &'static str,
    hash: &'static str,
    theme: Option<&'static str>,
    /// JS que se ejecuta antes de que arranque la app (p. ej. dejar datos guardados).
    setup: &'static str,
    steps: &'static [&'static str],
    probes: Vec<Probe>,
    shot: bool,
}

fn p(label: &'static str, js: &'static str, expect: Expect) -> Probe {
    Probe { label, js, expect }
}

fn scenarios() -> Vec<Scenario> {
    use Expect::*;
    vec![
        Scenario {
            name: "portada",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[],
            probes: vec![
                p("título", "pg().querySelector('.large-title').textContent.replace(/\\u00a0/g, ' ')", Eq("As nosas recetas")),
                p("tarjetas", "pg().querySelectorAll('.card').length", Eq("4")),
                p("receta del día", "!!pg().querySelector('.feature')", Eq("true")),
                p("categorías", "pg().querySelectorAll('.chip').length", Eq("9")),
                p("emojis flotando", "pg().querySelectorAll('.fl').length", Eq("5")),
                p("pestaña activa", "pg().querySelector('.tab.on').textContent.trim()", Eq("Recetas")),
                p("pantalla de carga quitada", "!!document.getElementById('splash')", Eq("false")),
            ],
            shot: true,
        },
        Scenario {
            name: "categoria",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &["click('[data-cat=\"Postre\"]')"],
            probes: vec![
                p("tarjetas de postre", "pg().querySelectorAll('.card').length", Eq("1")),
                p("nombre", "pg().querySelector('.card-name').textContent", Eq("Bizcocho de yogur")),
                p("sin receta del día al filtrar", "!!pg().querySelector('.feature')", Eq("false")),
            ],
            shot: false,
        },
        Scenario {
            name: "buscar",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &["type('.search input', 'chorizo')"],
            probes: vec![
                p("resultados", "pg().querySelectorAll('.card').length", Eq("1")),
                p("encuentra por ingrediente", "pg().querySelector('.card-name').textContent", Eq("Lentejas estofadas")),
            ],
            shot: false,
        },
        Scenario {
            name: "ficha",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[
                "openRecipe('Tortilla de patatas')",
                "click('[data-act=\"more\"]')",
                "click('.ing')",
            ],
            probes: vec![
                p("ruta", "location.hash.startsWith('#/r/')", Eq("true")),
                p("título", "pg().querySelector('.d-title').textContent", Eq("Tortilla de patatas")),
                p("raciones", "pg().querySelector('.serv-n').textContent", Eq("5")),
                p("huevos enteros", "pg().querySelector('.ing .ing-t').textContent", Eq("6 huevos")),
                p("dibujos de ingredientes", "[...pg().querySelectorAll('.ing .ing-img')].map((e) => e.dataset.k).join(',')", Eq("huevo,patata,cebolla,aceite,sal")),
                p("iconos de los pasos", "[...pg().querySelectorAll('.step .step-img')].map((e) => e.dataset.k).join(',')", Eq("cuchillo,sarten,varillas,sarten")),
                p("propietaria", "pg().querySelector('.d-owner > span:last-child').textContent.trim()", Eq("Receta de Mamá")),
                p("cebolla en medias", "pg().querySelectorAll('.ing .ing-t')[2].textContent", Eq("1 ½ cebollas")),
                p("patatas recalculadas", "pg().querySelectorAll('.ing .ing-t')[1].textContent", Eq("750 g patatas")),
                p("ingrediente tachado", "pg().querySelector('.ing').classList.contains('done')", Eq("true")),
                p("contador", "pg().querySelector('.ing-count').textContent", Eq("1 de 5 listos")),
                p("temporizadores detectados", "[...pg().querySelectorAll('.timer-chip')].map(b => b.textContent).join(',')", Eq("20 min,5 min,2 min")),
                p("pantallas apiladas", "document.querySelectorAll('#pages > .page').length", Eq("2")),
            ],
            shot: true,
        },
        Scenario {
            name: "volver",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &["openRecipe('Gazpacho andaluz')", "click('[data-act=\"back\"]')"],
            probes: vec![
                p("de vuelta en la portada", "location.hash", Eq("#/")),
                p("una sola pantalla", "document.querySelectorAll('#pages > .page').length", Eq("1")),
            ],
            shot: false,
        },
        Scenario {
            name: "favorita",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "openRecipe('Gazpacho andaluz')",
                "click('[data-act=\"fav\"]')",
                "window.__toast = document.querySelector('.toast')?.textContent || ''",
                "click('[data-act=\"back\"]')",
                "click('[data-tab=\"#/fav\"]')",
            ],
            probes: vec![
                p("título", "pg().querySelector('.large-title').textContent", Eq("Favoritas")),
                p("favoritas", "[...pg().querySelectorAll('.card-name')].map(e => e.textContent).join(',')", Eq("Gazpacho andaluz,Tortilla de patatas")),
                p("aviso", "window.__toast", Eq("Añadida a favoritas")),
            ],
            shot: false,
        },
        Scenario {
            name: "nueva",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "click('[data-act=\"new\"]')",
                "type('.title-input', 'Crema de calabaza')",
                "click('[data-category=\"Entrante\"]')",
                "addRows('ingredients', ['500 g calabaza', '1 puerro', '200 ml nata'])",
                "addRows('steps', ['Sofríe el puerro.', 'Cuece la calabaza 25 minutos y tritura.'])",
                "window.__rows = listInputs('ingredients').length; window.__icons = [...pg().querySelectorAll('.le[data-list=\"ingredients\"] .ing-img')].map((e) => e.dataset.k).join(','); window.__timer = pg().querySelector('.le-timer:not([hidden])')?.textContent",
                "click('[data-act=\"save\"]')",
            ],
            probes: vec![
                p("aparece un recuadro más", "window.__rows", Eq("4")),
                p("dibujos al escribir", "window.__icons", Eq("calabaza,puerro,nata,cuenco")),
                p("es de quien la crea", "JSON.parse(localStorage.getItem('recetas-v2')).find((r) => r.title === 'Crema de calabaza').owner", Eq("jorge")),
                p("temporizador en el paso", "window.__timer", Eq("⏱ 25 min")),
                p("abre la ficha nueva", "pg().querySelector('.d-title')?.textContent", Eq("Crema de calabaza")),
                p("categoría", "pg().querySelector('.d-cat').textContent", Eq("Entrante")),
                p("ingredientes", "pg().querySelectorAll('.ing').length", Eq("3")),
                p("temporizador del paso", "pg().querySelector('.timer-chip')?.textContent", Eq("25 min")),
                p("guardada", "JSON.parse(localStorage.getItem('recetas-v2')).length", Eq("5")),
            ],
            shot: false,
        },
        Scenario {
            name: "pegar",
            hash: "#/new",
            theme: None,
            setup: "",
            steps: &[
                "paste('ingredients', '- 2 huevos\\n- 200 g de harina\\n• 1 cucharada de azúcar')",
                "paste('steps', '1. Bate los huevos.\\n2) Mezcla con la harina.\\nPaso 3: Hornea 30 minutos.')",
            ],
            probes: vec![
                p("ingredientes repartidos", "listValues('ingredients')", Eq("2 huevos|200 g de harina|1 cucharada de azúcar")),
                p("pasos repartidos", "listValues('steps')", Eq("Bate los huevos.|Mezcla con la harina.|Hornea 30 minutos.")),
                p("números de los pasos", "[...pg().querySelectorAll('.le-step .step-badge')].map((e) => e.textContent).join('')", Eq("1234")),
                p("icono de cada paso", "[...pg().querySelectorAll('.le-step .step-img')].map((e) => e.dataset.k).join(',')", Eq("varillas,bol,horno,cuchara")),
            ],
            shot: true,
        },
        Scenario {
            name: "teclas",
            hash: "#/new",
            theme: None,
            setup: "",
            steps: &[
                "addRows('ingredients', ['sal', 'pimienta', 'aceite'])",
                "listInputs('ingredients')[0].focus(); key(listInputs('ingredients')[0], 'Enter')",
                "window.__afterEnter = listInputs('ingredients').length; window.__focusNew = document.activeElement === listInputs('ingredients')[1] && !listInputs('ingredients')[1].value",
                "key(document.activeElement, 'Backspace')",
                "window.__afterBack = listValues('ingredients')",
                "const i = listInputs('ingredients')[1]; i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); key(i, 'Backspace')",
            ],
            probes: vec![
                p("Intro abre un recuadro debajo", "window.__afterEnter", Eq("5")),
                p("y salta a él", "window.__focusNew", Eq("true")),
                p("Borrar en el vacío lo quita", "window.__afterBack", Eq("Sal al gusto|Pimienta al gusto|Aceite")),
                p("vaciar y borrar quita el del medio", "listValues('ingredients')", Eq("Sal al gusto|Aceite")),
                p("queda uno vacío al final", "listInputs('ingredients').length", Eq("3")),
            ],
            shot: false,
        },
        Scenario {
            name: "cantidades",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &[
                "const i = listInputs('ingredients')[0]; i.focus(); typeIn(i, 'Huevos'); key(i, 'Enter')",
                "window.__q1 = document.activeElement.classList.contains('le-qty'); typeIn(document.activeElement, '3'); key(document.activeElement, 'Enter')",
                "window.__n1 = document.activeElement === listInputs('ingredients')[1]; const i = listInputs('ingredients')[1]; typeIn(i, 'Harina de trigo'); key(i, 'Enter')",
                "typeIn(document.activeElement, '250'); key(document.activeElement, 'Enter')",
                "const i = listInputs('ingredients')[2]; typeIn(i, 'Aceite de oliva'); key(i, 'Enter')",
                "window.__u3 = pg().querySelectorAll('.le-unit')[2].value; typeIn(document.activeElement, '2'); key(document.activeElement, 'Enter')",
                "const i = listInputs('ingredients')[3]; typeIn(i, 'Leche'); key(i, 'Enter')",
                "typeIn(document.activeElement, '0,5'); const u = pg().querySelectorAll('.le-unit')[3]; u.value = 'l'; u.dispatchEvent(new Event('change', { bubbles: true }))",
                "const i = listInputs('ingredients')[4]; i.focus(); typeIn(i, 'Ajo'); key(i, 'Enter')",
                "typeIn(document.activeElement, '2'); key(document.activeElement, 'Enter')",
                "const i = listInputs('ingredients')[5]; typeIn(i, 'Sal'); key(i, 'Enter')",
                "window.__n6 = document.activeElement === listInputs('ingredients')[6]; const i = listInputs('ingredients')[6]; typeIn(i, '1 sobre de levadura'); i.dispatchEvent(new Event('change', { bubbles: true }))",
                "pg().querySelector('[data-list=\"ingredients\"]').scrollIntoView({ block: 'start' })",
            ],
            probes: vec![
                p("tras el nombre, a la cantidad", "window.__q1", Eq("true")),
                p("tras la cantidad, al siguiente", "window.__n1", Eq("true")),
                p("aceite en cucharadas", "window.__u3", Eq("cda")),
                p("«al gusto» no pide cantidad", "window.__n6", Eq("true")),
                p("lo escrito de corrido se reparte", "[...pg().querySelectorAll('.le-ing')][6].querySelector('.le-qty').value + '|' + [...pg().querySelectorAll('.le-unit')][6].value + '|' + listInputs('ingredients')[6].value", Eq("1|sobre|Levadura")),
                p("las líneas", "listValues('ingredients')", Eq("3 huevos|250 g de harina de trigo|2 cucharadas de aceite de oliva|½ l de leche|2 dientes de ajo|Sal al gusto|1 sobre de levadura")),
            ],
            shot: true,
        },
        Scenario {
            name: "cantidades-editar",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "openRecipe('Tortilla de patatas')", "click('[data-act=\"edit\"]')",
                "window.__parts = [...pg().querySelectorAll('.le-ing')].slice(0, 5).map((r) => r.querySelector('.le-qty').value + ' ' + r.querySelector('.le-unit').value + ' ' + r.querySelector('.le-input').value).join('|'); const q = pg().querySelectorAll('.le-qty')[0]; typeIn(q, '6')",
                "click('[data-act=\"save\"]')",
            ],
            probes: vec![
                p("se reparte al editar", "window.__parts", Eq("5 ud huevos|600 g patatas|1 ud cebolla|200 ml aceite de oliva| gusto Sal")),
                p("lo tocado cambia, lo demás queda igual", "getRecipe('ejemplo-1').ingredients.join('|')", Eq("6 huevos|600 g patatas|1 cebolla|200 ml aceite de oliva|Sal al gusto")),
            ],
            shot: false,
        },
        Scenario {
            name: "menu-unidades",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &[
                "const i = listInputs('ingredients')[0]; i.focus(); typeIn(i, 'Aceite de oliva'); key(i, 'Enter'); typeIn(document.activeElement, '3')",
                "pg().querySelector('.le-unit-btn').click()",
                "window.__rec = document.querySelector('.um-opt.rec')?.dataset.u; window.__on = document.querySelector('.um-opt.on')?.dataset.u; window.__n = document.querySelectorAll('.um-opt').length",
            ],
            probes: vec![
                p("se abre el menú", "!!document.querySelector('.unit-menu')", Eq("true")),
                p("todas las unidades", "window.__n", Eq("18")),
                p("marca la que le va", "window.__rec", Eq("cda")),
                p("y la elegida", "window.__on", Eq("cda")),
            ],
            shot: true,
        },
        Scenario {
            name: "menu-unidades-elegir",
            hash: "#/new",
            theme: None,
            setup: "",
            steps: &[
                "const i = listInputs('ingredients')[0]; i.focus(); typeIn(i, 'Aceite de oliva'); key(i, 'Enter'); typeIn(document.activeElement, '30')",
                "pg().querySelector('.le-unit-btn').click()",
                "document.querySelector('.um-opt[data-u=\"g\"]').click()",
            ],
            probes: vec![
                p("se cierra", "!!document.querySelector('.unit-menu')", Eq("false")),
                p("cambia la unidad", "pg().querySelector('.le-unit-btn').textContent.trim()", Eq("⚖️g")),
                p("la línea", "listValues('ingredients')", Eq("30 g de aceite de oliva")),
            ],
            shot: false,
        },
        Scenario {
            name: "fondo-animado",
            hash: "#/ajustes",
            theme: Some("light"),
            setup: "",
            steps: &["click('[data-user=\"lorena\"]')", "wait(300)"],
            probes: vec![
                p("ingredientes flotando", "pg().querySelectorAll(':scope > .bg-anim .bg-e').length", Eq("44")),
                p("sigue tras repintar", "pg().firstElementChild.className", Eq("bg-anim")),
                p("se mueven", "getComputedStyle(pg().querySelector('.bg-e')).animationName", Eq("bg-rise")),
            ],
            shot: false,
        },
        Scenario {
            name: "portada-vista",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["wait(400)"],
            probes: vec![p("fondo", "!!pg().querySelector('.bg-anim')", Eq("true"))],
            shot: true,
        },
        Scenario {
            name: "portada-oscura",
            hash: "#/",
            theme: Some("dark"),
            setup: "",
            steps: &["wait(400)"],
            probes: vec![p("fondo", "!!pg().querySelector('.bg-anim')", Eq("true"))],
            shot: true,
        },
        Scenario {
            name: "iconos",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &[
                "type('.title-input', 'Caldeirada'); click('[data-more=\"emoji\"]')",
                "window.__n = document.querySelectorAll('.emoji-menu [data-pick]').length; window.__shot = 1",
            ],
            probes: vec![
                p("se abren todos", "window.__n > 150", Eq("true")),
                p("el botón dice cuántos", "pg().querySelector('[data-more=\"emoji\"] b').textContent", Eq("157")),
            ],
            shot: true,
        },
        Scenario {
            name: "iconos-elegir",
            hash: "#/new",
            theme: None,
            setup: "",
            steps: &[
                "type('.title-input', 'Caldeirada'); click('[data-more=\"emoji\"]')",
                "document.querySelector('.emoji-menu [data-pick=\"🦞\"]').click()",
                "window.__first = pg().querySelector('.emoji-row .emoji.on')?.textContent; window.__menu = !!document.querySelector('.emoji-menu'); click('[data-act=\"save\"]')",
            ],
            probes: vec![
                p("se cierra el menú", "window.__menu", Eq("false")),
                p("aparece en la fila", "window.__first", Eq("🦞")),
                p("guardado", "app.recipes.find((r) => r.title === 'Caldeirada').emoji", Eq("🦞")),
            ],
            shot: false,
        },
        Scenario {
            name: "azar-categoria",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[
                "click('[data-act=\"random\"]')",
                "document.querySelector('[data-mode=\"cat\"]').click(); document.querySelector('[data-rcat=\"Postre\"]').click()",
                "window.__n = document.querySelector('[data-spin] small').textContent; document.querySelector('[data-spin]').click(); wait(3500)",
            ],
            probes: vec![
                p("cuenta las del sorteo", "window.__n", Eq("solo hay 1")),
                p("sale la de la categoría", "document.querySelector('.rnd-card.final .rnd-title')?.textContent", Eq("Bizcocho de yogur")),
                p("se recuerda", "JSON.parse(localStorage.getItem('recetas-azar')).cats.join(',')", Eq("Postre")),
            ],
            shot: true,
        },
        Scenario {
            name: "azar-elegidas",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[
                "click('[data-act=\"random\"]')",
                "document.querySelector('[data-mode=\"pick\"]').click(); document.querySelector('[data-rid=\"ejemplo-1\"]').click(); document.querySelector('[data-rid=\"ejemplo-2\"]').click()",
                "window.__n = document.querySelector('[data-spin] small').textContent; window.__shotPick = 1",
                "document.querySelector('[data-spin]').click(); wait(3500)",
                "window.__got = document.querySelector('.rnd-card.final .rnd-title')?.textContent; document.querySelector('.rnd-actions [data-open]').click(); wait(400)",
            ],
            probes: vec![
                p("entre las marcadas", "window.__n", Eq("entre 2")),
                p("sale una de ellas", "['Tortilla de patatas', 'Gazpacho andaluz'].includes(window.__got)", Eq("true")),
                p("y la abre", "pg().querySelector('.d-title')?.textContent === window.__got", Eq("true")),
            ],
            shot: false,
        },
        Scenario {
            name: "azar-lista",
            hash: "#/",
            theme: Some("light"),
            setup: "localStorage.setItem('recetas-azar', JSON.stringify({ mode: 'pick', ids: ['ejemplo-1', 'ejemplo-3'] }));",
            steps: &["click('[data-act=\"random\"]')", "wait(300)"],
            probes: vec![p("marcadas de la otra vez", "document.querySelectorAll('.rnd-item.on').length", Eq("2"))],
            shot: true,
        },
        Scenario {
            name: "receta-escrita",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &[
                "click('[data-act=\"paste-recipe\"]')",
                r#"const b = document.querySelector('.paste-box'); b.value = 'TORTILLA DE PATATAS\nPara 4 personas\nTiempo: 45 min\n\nIngredientes\n- 6 huevos\n- 700 g de patatas\n- 1 cebolla\n- aceite de oliva\n- sal\n\nElaboración\n1. Pela las patatas y córtalas en láminas finas. Pica\nla cebolla.\n2. Fríe las patatas y la cebolla a fuego lento en abun-\ndante aceite durante 20 minutos.\n3. Bate los huevos con sal y cuaja la tortilla.'; b.dispatchEvent(new Event('input', { bubbles: true })); window.__shot = 1"#,
                "document.querySelector('[data-parse]').click(); wait(500)",
                "pg().querySelector('[data-list=\"ingredients\"]').scrollIntoView({ block: 'start' })",
            ],
            probes: vec![
                p("título", "pg().querySelector('.title-input').value", Eq("Tortilla de patatas")),
                p("ingredientes", "listValues('ingredients')", Eq("6 huevos|700 g de patatas|1 cebolla|aceite de oliva|sal")),
                p("cantidades repartidas", "[...pg().querySelectorAll('.le-qty')].slice(0, 2).map((q) => q.value).join(',')", Eq("6,700")),
                p("pasos unidos aunque estén cortados", "listValues('steps')", Eq("Pela las patatas y córtalas en láminas finas. Pica la cebolla.|Fríe las patatas y la cebolla a fuego lento en abundante aceite durante 20 minutos.|Bate los huevos con sal y cuaja la tortilla.")),
                p("tiempo", "pg().querySelector('[data-k=\"time\"] input').value", Eq("45")),
                p("raciones", "pg().querySelector('[data-k=\"servings\"] input').value", Eq("4")),
                p("iconos de los pasos", "[...pg().querySelectorAll('.le-step .step-img')].map((e) => e.dataset.k).join(',')", Eq("cuchillo,sarten,sarten,cuchara")),
            ],
            shot: true,
        },
        Scenario {
            name: "receta-escrita-formatos",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[],
            probes: vec![
                p("sin apartados", r#"JSON.stringify(parseRecipeText('Lentejas con chorizo\n300 g de lentejas\n1 chorizo\n2 dientes de ajo\nSal\nPon las lentejas en remojo la noche anterior. Al día siguiente ponlas en una olla con agua fría y el chorizo. Cuece 40 minutos a fuego suave.'))"#,
                  Eq(r#"{"title":"Lentejas con chorizo","ingredients":["300 g de lentejas","1 chorizo","2 dientes de ajo","Sal"],"steps":["Pon las lentejas en remojo la noche anterior.","Al día siguiente ponlas en una olla con agua fría y el chorizo.","Cuece 40 minutos a fuego suave."],"servings":0,"time":0,"notes":""}"#)),
                p("por párrafos y líneas cortadas", r#"JSON.stringify(parseRecipeText('Filloas\nIngredientes:\n3 huevos\n250 g de harina de\ntrigo\nuna pizca de sal\nPreparación:\nBate los huevos con la harina hasta que no queden\ngrumos.\n\nDeja reposar 1 hora.').steps.concat(parseRecipeText('Filloas\nIngredientes:\n3 huevos\n250 g de harina de\ntrigo\nuna pizca de sal\nPreparación:\nx').ingredients))"#,
                  Eq(r#"["Bate los huevos con la harina hasta que no queden grumos.","Deja reposar 1 hora.","3 huevos","250 g de harina de trigo","una pizca de sal"]"#)),
                p("numerada y sin título de preparación (cuaderno)", r#"JSON.stringify([parseRecipeText('6. TARTA DE QUESO\nINGREDIENTES\n- 4 huevos\n- mantequilla para el molde\n\nSepara en dos boles las yemas de las claras. Añade el azúcar\na las claras y bate.\n\nHorno caliente a 160°, 40 minutos.')].map((r) => [r.title, r.ingredients, r.steps]))"#,
                  Eq(r#"[["Tarta de queso",["4 huevos","mantequilla para el molde"],["Separa en dos boles las yemas de las claras. Añade el azúcar a las claras y bate.","Horno caliente a 160°, 40 minutos."]]]"#)),
                p("raciones en el apartado, «Paso 1:» y notas", r#"JSON.stringify(parseRecipeText('Receta: Bizcocho\nUn bizcocho esponjoso.\nINGREDIENTES (8 raciones)\n• 3 huevos\n• 1 sobre de levadura\nMODO DE PREPARACIÓN\nPaso 1: Precalienta el horno.\nPaso 2: Hornea 35 minutos.\nTrucos\nPincha con un palillo.'))"#,
                  Eq(r#"{"title":"Bizcocho","ingredients":["3 huevos","1 sobre de levadura"],"steps":["Precalienta el horno.","Hornea 35 minutos."],"servings":8,"time":0,"notes":"Un bizcocho esponjoso.\nPincha con un palillo."}"#)),
            ],
            shot: false,
        },
        Scenario {
            name: "azar-todas-categorias",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["click('[data-act=\"random\"]')", "document.querySelector('[data-rcat=\"Bebida\"]').click()"],
            probes: vec![
                p("salen todas", "document.querySelectorAll('.random-menu [data-rcat]').length", Eq("9")),
                p("sin recetas no se sortea", "document.querySelector('[data-spin]').disabled + ' ' + document.querySelector('[data-spin] small').textContent", Eq("true no hay ninguna")),
            ],
            shot: false,
        },
        Scenario {
            name: "azar-buscar",
            hash: "#/",
            theme: Some("light"),
            setup: "localStorage.setItem('recetas-azar', JSON.stringify({ mode: 'pick', ids: [] }));",
            steps: &[
                "click('[data-act=\"random\"]')",
                "document.querySelector('[data-fcat=\"Cena\"]').click(); window.__cena = [...document.querySelectorAll('.rnd-item')].filter((b) => !b.hidden).length",
                "document.querySelector('[data-fcat=\"\"]').click(); const i = document.querySelector('.rnd-search input'); i.value = 'huevo'; i.dispatchEvent(new Event('input'))",
                "window.__huevo = [...document.querySelectorAll('.rnd-item')].filter((b) => !b.hidden).map((b) => b.querySelector('.rnd-name').firstChild.textContent.trim()).join('|'); document.querySelector('[data-bulk=\"all\"]').click()",
            ],
            probes: vec![
                p("filtra por categoría", "window.__cena", Eq("2")),
                p("busca por ingrediente", "window.__huevo", Eq("Tortilla de patatas|Bizcocho de yogur")),
                p("marca las que se ven", "document.querySelector('.rnd-count').textContent + ' · ' + document.querySelector('[data-spin] small').textContent", Eq("2 marcadas · entre 2")),
            ],
            shot: true,
        },
        Scenario {
            name: "barra-animada",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["click('.tab[data-tab=\"#/fav\"]'); wait(150)"],
            probes: vec![
                p("viaja de Recetas a Favoritas", "(() => { const n = pg().querySelector('.tabbar'); return [n.classList.contains('moved'), n.style.getPropertyValue('--from'), n.style.getPropertyValue('--to')].join(','); })()", Eq("true,0,1")),
                p("el corazón se anima", "getComputedStyle(pg().querySelector('.tab-fav .ico')).animationName", Eq("tab-heart")),
            ],
            shot: true,
        },
        Scenario {
            name: "nevera-vacia",
            hash: "#/nevera",
            theme: Some("light"),
            setup: "",
            steps: &[],
            probes: vec![
                p("cuatro pestañas", "pg().querySelectorAll('.tab').length", Eq("4")),
                p("propone lo más usado", "pg().querySelectorAll('.nv-q').length > 3", Eq("true")),
            ],
            shot: true,
        },
        Scenario {
            name: "nevera",
            hash: "#/nevera",
            theme: Some("light"),
            setup: "",
            steps: &[
                "typeIn(pg().querySelector('.nv-input'), 'huevos, patatas'); wait(100)",
                "const i = pg().querySelector('.nv-input'); typeIn(i, 'ceb'); window.__sug = [...pg().querySelectorAll('.nv-sug .sug')].map((b) => b.textContent.trim()).slice(0, 3).join('|')",
                "pg().querySelector('.nv-sug .sug').click(); wait(300)",
            ],
            probes: vec![
                p("lo que tengo", "[...pg().querySelectorAll('.nv-chip')].map((s) => s.textContent.replace('×', '').trim()).join('|')", Eq("Huevos|Patatas|Cebolla")),
                p("sugiere al escribir", "window.__sug.split('|')[0]", Eq("Cebolla")),
                p("la que más se parece", "pg().querySelector('.nv-best-title')?.textContent", Eq("Tortilla de patatas")),
                p("la tiene toda", "pg().querySelector('.nv-best .nv-all') !== null", Eq("true")),
                p("las demás, con lo que falta", "[...pg().querySelectorAll('.nv-row-title')].map((t) => t.textContent).join('|')", Eq("Bizcocho de yogur|Lentejas estofadas")),
            ],
            shot: true,
        },
        Scenario {
            name: "nevera-falta",
            hash: "#/nevera",
            theme: Some("dark"),
            setup: "localStorage.setItem('recetas-nevera', JSON.stringify({ items: ['Tomate', 'Pepino', 'Lentejas'], basics: true }));",
            steps: &["wait(300)"],
            probes: vec![
                p("ordenadas por parecido", "[pg().querySelector('.nv-best-title').textContent, ...[...pg().querySelectorAll('.nv-row-title')].map((t) => t.textContent)].join('|')", Eq("Gazpacho andaluz|Lentejas estofadas")),
                p("dice lo que falta", "pg().querySelectorAll('.nv-best .nv-miss').length > 0", Eq("true")),
            ],
            shot: true,
        },
        Scenario {
            name: "despensa-sugerencias",
            hash: "#/despensa",
            theme: Some("light"),
            setup: "",
            steps: &[
                "typeIn(pg().querySelector('.try-input'), '2 dientes de aj'); window.__s = [...pg().querySelectorAll('.try-sug .sug')].map((b) => b.textContent.trim()).slice(0, 2).join('|')",
                "pg().querySelector('.try-sug .sug').click(); wait(500)",
            ],
            probes: vec![
                p("sugiere al escribir", "window.__s.split('|')[0]", Eq("Ajo")),
                p("rellena con la cantidad", "pg().querySelector('.try-input').value", Eq("2 dientes de ajo")),
                p("marca el dibujo", "pg().querySelector('.pantry-item.hit')?.dataset.k", Eq("ajo")),
            ],
            shot: false,
        },
        Scenario {
            name: "foto-receta",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &["click('[data-act=\"paste-recipe\"]')"],
            probes: vec![
                // Que lea de verdad la foto lo comprueba `cargo run --release --bin foto` (necesita tiempo real).
                p("se ve el botón de la cámara", "!!document.querySelector('.paste-menu [data-shoot]') && document.querySelector('.pr-cam').getAttribute('capture')", Eq("environment")),
            ],
            shot: true,
        },
        Scenario {
            name: "sin-nombre",
            hash: "#/new",
            theme: None,
            setup: "",
            steps: &["click('[data-act=\"save\"]')"],
            probes: vec![
                p("sigue en el formulario", "location.hash", Eq("#/new")),
                p("aviso", "document.querySelector('.toast')?.textContent || ''", Eq("Ponle un nombre a la receta")),
            ],
            shot: true,
        },
        Scenario {
            name: "editar",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "openRecipe('Bizcocho de yogur')",
                "click('[data-act=\"edit\"]')",
                "type('.title-input', 'Bizcocho de limón')",
                "click('[data-act=\"save\"]')",
            ],
            probes: vec![
                p("título cambiado", "pg().querySelector('.d-title').textContent", Eq("Bizcocho de limón")),
                p("vuelve a la ficha", "location.hash.startsWith('#/r/')", Eq("true")),
                p("sin hoja abierta", "document.querySelectorAll('#pages > .page').length", Eq("2")),
            ],
            shot: false,
        },
        Scenario {
            name: "borrar",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "openRecipe('Lentejas estofadas')",
                "click('[data-act=\"edit\"]')",
                "click('[data-act=\"delete\"]')",
                "document.querySelector('.alert [data-v=\"1\"]').click()",
            ],
            probes: vec![
                p("de vuelta en la portada", "location.hash", Eq("#/")),
                p("quedan 3", "pg().querySelectorAll('.card').length", Eq("3")),
                p("ya no está", "[...pg().querySelectorAll('.card-name')].some(e => e.textContent.includes('Lentejas'))", Eq("false")),
            ],
            shot: false,
        },
        Scenario {
            name: "cocina",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "openRecipe('Gazpacho andaluz')",
                "click('[data-act=\"cook\"]')",
                "document.querySelector('.cook-next').click()",
                "window.__step = document.querySelector('.cook-count').textContent",
                "document.querySelector('.cook-next').click()",
                "document.querySelector('.cook-next').click()",
                "window.__last = document.querySelector('.cook-next').textContent",
                "document.querySelector('.cook-next').click()",
                "wait(2500)",
            ],
            probes: vec![
                p("pasa de página", "window.__step", Eq("2/4")),
                p("último botón", "window.__last", Eq("¡Terminado!")),
                p("se cierra al terminar", "!!document.querySelector('.cook')", Eq("false")),
                p("cuenta la vez", "pg().querySelector('.d-meta').textContent", Has("Hecha 1 vez")),
            ],
            shot: false,
        },
        Scenario {
            name: "cocina-vista",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["openRecipe('Tortilla de patatas')", "click('[data-act=\"cook\"]')", "document.querySelector('.cook-next').click()"],
            probes: vec![p("paso 1", "document.querySelector('.cook-count').textContent", Eq("2/5"))],
            shot: true,
        },
        Scenario {
            name: "temporizador",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["openRecipe('Tortilla de patatas')", "click('.timer-chip')"],
            probes: vec![
                p("aparece arriba", "document.querySelectorAll('.timer').length", Eq("1")),
                p("cuenta atrás", "document.querySelector('.timer-left').textContent", Has("19:5")),
                p("etiqueta", "document.querySelector('.timer-txt small').textContent", Eq("Tortilla de patatas · paso 2")),
                p("guardado", "JSON.parse(localStorage.getItem('recetas-timers')).length", Eq("1")),
            ],
            shot: true,
        },
        Scenario {
            name: "cocina-temporizador",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[
                "openRecipe('Tortilla de patatas')", "click('[data-act=\"cook\"]')",
                "document.querySelector('.cook-next').click(); document.querySelector('.cook-next').click()",
                "window.__idle = document.querySelector('.cook-timer b').textContent; document.querySelector('.cook-timer').click(); wait(400)",
                "const t = document.querySelector('.cook-track'); t.style.scrollBehavior = 'auto'; t.scrollLeft = t.clientWidth * 2",
            ],
            probes: vec![
                p("dice cómo empezar", "window.__idle", Eq("Iniciar temporizador")),
                p("en marcha", "document.querySelector('.cook-timer').dataset.state + ' · ' + document.querySelector('.cook-timer b').textContent", Eq("running · En marcha")),
                p("cuenta atrás en el botón", "document.querySelector('.cook-timer small').textContent", Has("Quedan 19:5")),
                p("y arriba", "document.querySelectorAll('.timer').length", Eq("1")),
            ],
            shot: true,
        },
        Scenario {
            name: "cocina-temporizador-parar",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "openRecipe('Tortilla de patatas')", "click('[data-act=\"cook\"]')",
                "document.querySelector('.cook-next').click(); document.querySelector('.cook-next').click()",
                "document.querySelector('.cook-timer').click(); wait(300)", "document.querySelector('.cook-timer').click(); wait(300)",
            ],
            probes: vec![
                p("se para al tocarlo otra vez", "document.querySelectorAll('.timer').length + ' · ' + document.querySelector('.cook-timer').dataset.state", Eq("0 · idle")),
            ],
            shot: false,
        },
        Scenario {
            name: "ancho-portada",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[],
            probes: vec![
                p("varias columnas", "getComputedStyle(pg().querySelector('.grid')).gridTemplateColumns.split(' ').length >= 4", Eq("true")),
                p("sin marco de iPhone", "Math.round(document.getElementById('phone').getBoundingClientRect().width) === innerWidth", Eq("true")),
            ],
            shot: true,
        },
        Scenario {
            name: "ancho-receta",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["openRecipe('Tortilla de patatas')"],
            probes: vec![p("texto en su columna", "Math.round(pg().querySelector('.d-body').getBoundingClientRect().width)", Eq("820"))],
            shot: true,
        },
        Scenario {
            name: "tablet-portada",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[],
            probes: vec![p("tres o más columnas", "getComputedStyle(pg().querySelector('.grid')).gridTemplateColumns.split(' ').length >= 3", Eq("true"))],
            shot: true,
        },
        Scenario {
            name: "tablet-formulario",
            hash: "#/new",
            theme: Some("dark"),
            setup: "",
            steps: &["wait(300)"],
            probes: vec![p("centrado como una ventana", "Math.round(pg().getBoundingClientRect().left) > 20", Eq("true"))],
            shot: true,
        },
        Scenario {
            name: "raciones",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[],
            probes: vec![
                p("huevos enteros", "scaleIngredient('5 huevos', 1.25)", Eq("6 huevos")),
                p("nunca 0 huevos", "scaleIngredient('5 huevos', 0.1)", Eq("1 huevo")),
                p("zanahorias redondeadas", "scaleIngredient('100 g zanahorias', 1.23)", Eq("120 g zanahorias")),
                p("harina al gramo", "scaleIngredient('100 g de harina', 1.23)", Eq("123 g de harina")),
                p("levadura al medio gramo", "scaleIngredient('3 g levadura', 1.5)", Eq("4,5 g levadura")),
                p("mantequilla al gramo", "scaleIngredient('250 g mantequilla', 1.1)", Eq("275 g mantequilla")),
                p("patatas", "scaleIngredient('600 g patatas', 1.25)", Eq("750 g patatas")),
                p("cebolla en medias", "scaleIngredient('1 cebolla', 1.25)", Eq("1 ½ cebollas")),
                p("medio pepino a uno", "scaleIngredient('1/2 pepino', 2)", Eq("1 pepino")),
                p("pepino y medio", "scaleIngredient('1/2 pepino', 3)", Eq("1 ½ pepinos")),
                p("dientes de ajo en singular", "scaleIngredient('2 dientes de ajo', 0.5)", Eq("1 diente de ajo")),
                p("rango", "scaleIngredient('2-3 dientes de ajo', 2)", Eq("4-6 dientes de ajo")),
                p("cucharadas en medias", "scaleIngredient('2 cucharadas vinagre de Jerez', 1.25)", Eq("2 ½ cucharadas vinagre de Jerez")),
                p("cucharada a plural", "scaleIngredient('1 cucharada de aceite', 2)", Eq("2 cucharadas de aceite")),
                p("limones", "scaleIngredient('1 limón', 2)", Eq("2 limones")),
                p("limón", "scaleIngredient('2 limones', 0.5)", Eq("1 limón")),
                p("kilos de tomate", "scaleIngredient('1 kg tomates maduros', 1.25)", Eq("1,3 kg tomates maduros")),
                p("kilos a gramos", "scaleIngredient('1 kg harina', 0.5)", Eq("500 g harina")),
                p("litros a mililitros", "scaleIngredient('1,5 l agua', 0.5)", Eq("750 ml agua")),
                p("aceite", "scaleIngredient('200 ml aceite de oliva', 1.25)", Eq("250 ml aceite de oliva")),
                p("pizcas enteras", "scaleIngredient('1 pizca de sal', 3)", Eq("3 pizcas de sal")),
                p("sobre de levadura", "scaleIngredient('1 sobre de levadura', 1.5)", Eq("1 ½ sobres de levadura")),
                p("sin cantidad no cambia", "scaleIngredient('Sal al gusto', 3)", Eq("Sal al gusto")),
                p("pegado a la unidad", "scaleIngredient('200g harina', 1.5)", Eq("300g harina")),
                p("negrita de la cantidad", "ingredientHTML('1 ½ cucharadas de aceite')", Eq("<b>1 ½ cucharadas</b> de aceite")),
            ],
            shot: false,
        },
        Scenario {
            name: "pitido",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "window.__b = 0; const ob = beep; beep = () => { window.__b++; ob(); }",
                "startTimer(10, 'Prueba')",
                "wait(10500)",
                "window.__first = window.__b",
                "wait(6200)",
            ],
            probes: vec![
                p("pita al acabar", "window.__first", Eq("1")),
                p("vuelve a pitar a los 6 s", "window.__b", Eq("2")),
                p("se ve terminado", "document.querySelector('.timer').classList.contains('done')", Eq("true")),
                p("texto", "document.querySelector('.timer-left').textContent", Eq("¡Listo!")),
            ],
            shot: false,
        },
        Scenario {
            // Con el sonido encendido, el iPhone enseña el icono de audio en la isla: solo debe estarlo con un temporizador pendiente.
            name: "sonido-solo-con-temporizador",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "window.__as = { type: 'auto' }; Object.defineProperty(navigator, 'audioSession', { value: window.__as, configurable: true })",
                "window.__s = () => (audioCtx ? 'encendido' : 'apagado') + ' ' + window.__as.type; window.__tap = () => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))",
                "window.__tap(); window.__toque = window.__s()",
                "startTimer(600, 'Prueba'); window.__ctx = audioCtx; window.__marcha = window.__s()",
                "document.querySelector('.timer-x').click(); wait(300)", "window.__quitado = window.__s() + ' ' + window.__ctx.state",
                "startTimer(1, 'Prueba'); wait(1500)", "window.__sonando = window.__s()",
                "timers.list[0].rings = RING_TIMES; wait(2500)", "window.__tap(); window.__acabado = window.__s() + ' ' + document.querySelectorAll('.timer').length",
            ],
            probes: vec![
                p("tocar la pantalla no lo enciende", "window.__toque", Eq("apagado auto")),
                p("encendido con un temporizador en marcha", "window.__marcha", Eq("encendido playback")),
                p("se apaga al quitarlo", "window.__quitado", Eq("apagado auto closed")),
                p("encendido mientras suena", "window.__sonando", Eq("encendido playback")),
                p("se apaga al terminar de sonar", "window.__acabado", Eq("apagado auto 1")),
            ],
            shot: false,
        },
        Scenario {
            name: "pitido-al-volver",
            hash: "#/",
            theme: None,
            // Un temporizador que terminó hace 40 s, con la app cerrada.
            setup: "localStorage.setItem('recetas-timers', JSON.stringify([{ id: 'x', label: 'Prueba', end: Date.now() - 40000, total: 60, done: false }]));",
            steps: &[
                "window.__b = 0; const ob = beep; beep = () => { window.__b++; ob(); }",
                "wait(6500)",
            ],
            probes: vec![
                p("no suena todo de golpe", "window.__b", Eq("1")),
                p("aparece terminado", "document.querySelector('.timer-left').textContent", Eq("¡Listo!")),
            ],
            shot: false,
        },
        Scenario {
            name: "quien-eres",
            hash: "#/",
            theme: Some("light"),
            setup: "localStorage.removeItem('recetas-usuario');",
            steps: &["wait(400)", "window.__who = !!document.querySelector('.who'); window.__names = [...document.querySelectorAll('.who-btn > span:last-child')].map((b) => b.textContent.trim()).join('|')"],
            probes: vec![
                p("pregunta quién eres", "window.__who", Eq("true")),
                p("tres usuarios", "window.__names", Eq("Mamá|Jorge|Lorena")),
            ],
            shot: true,
        },
        Scenario {
            name: "elegir-usuario",
            hash: "#/",
            theme: None,
            setup: "localStorage.removeItem('recetas-usuario');",
            steps: &["wait(400)", "document.querySelector('.who-btn[data-user=\"lorena\"]').click()", "wait(300)"],
            probes: vec![
                p("guardado", "localStorage.getItem('recetas-usuario')", Eq("lorena")),
                p("se cierra", "!!document.querySelector('.who')", Eq("false")),
            ],
            shot: false,
        },
        Scenario {
            name: "usuarios",
            hash: "#/ajustes",
            theme: Some("light"),
            setup: "",
            steps: &["click('.users [data-user=\"mari-carmen\"]')"],
            probes: vec![
                p("el tema sigue igual", "localStorage.getItem('recetas-theme')", Eq("light")),
                p("cambia de usuario", "localStorage.getItem('recetas-usuario')", Eq("mari-carmen")),
                p("marcada", "pg().querySelector('.users .row.on').dataset.user", Eq("mari-carmen")),
                p("cuenta sus recetas", "pg().querySelector('.users [data-user=\"mari-carmen\"] small').textContent", Eq("2 recetas")),
                p("sin contraseña", "!!pg().querySelector('input[type=\"password\"]')", Eq("false")),
            ],
            shot: true,
        },
        Scenario {
            name: "tarjetas-propietario",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &["type('.search input', 'lorena')"],
            probes: vec![
                p("nombre en la tarjeta", "[...pg().querySelectorAll('.card .card-owner')].map((e) => e.textContent).join('|')", Eq("Lorena")),
            ],
            shot: false,
        },
        Scenario {
            name: "cambiar-propietario",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &["openRecipe('Gazpacho andaluz')", "click('[data-act=\"edit\"]')", "click('[data-owner=\"jorge\"]')", "click('[data-act=\"save\"]')"],
            probes: vec![
                p("guardado", "JSON.parse(localStorage.getItem('recetas-v2')).find((r) => r.title === 'Gazpacho andaluz').owner", Eq("jorge")),
            ],
            shot: false,
        },
        Scenario {
            name: "despensa",
            hash: "#/despensa",
            theme: Some("light"),
            setup: "",
            steps: &["type('.try-input', '2 dientes de ajo')"],
            probes: vec![
                p("todos los dibujos", "pg().querySelectorAll('.pantry-item').length === INGREDIENTS.length && INGREDIENTS.length > 150", Eq("true")),
                p("dibujos válidos", "[...pg().querySelectorAll('.pantry-item svg')].filter((x) => x.getBBox().width < 10).map((x) => x.closest('.pantry-item').dataset.k).join(',')", Eq("")),
                p("prueba un ingrediente", "pg().querySelector('.pantry-item.hit').dataset.k", Eq("ajo")),
                p("nombre", "pg().querySelector('.try-name').textContent", Eq("Ajo")),
            ],
            shot: true,
        },
        Scenario {
            name: "ingredientes-web",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &[
                "fetch('tools/comprobar/datos/ingredientes-web.txt').then((r) => r.text()).then((t) => { const l = t.split('\\n').filter(Boolean); const miss = l.filter((x) => ingredientKey(x) === ICON_DEFAULT); window.__web = l.length; window.__miss = miss.length; window.__muestras = [['200 g de harina de fuerza', 'harina'], ['2 dientes de ajo', 'ajo'], ['caldo de pollo', 'caldo'], ['aceite de oliva virgen extra', 'aceite'], ['azúcar moreno', 'azucar-moreno'], ['3 medidas de yogur de harina', 'harina'], ['lomos de bacalao', 'bacalao'], ['sal y pimienta', 'sal'], ['Pimientos de Padrón', 'pimiento-rojo'], ['1 limón (zumo)', 'limon'], ['salsa de soja', 'soja'], ['mantequilla de cacahuete', 'cacahuete'], ['200 ml de nata para montar', 'nata'], ['huevos L', 'huevo'], ['pimienta negra', 'pimienta'], ['lo que te guste de fruta', 'fruta']].filter(([t, k]) => ingredientKey(t) !== k).map(([t]) => t + '→' + ingredientKey(t)).join(' | '); })",
                "wait(1500)",
            ],
            probes: vec![
                p("lista de la web cargada", "window.__web > 8000", Eq("true")),
                p("casi todos con dibujo (≥ 99 %)", "window.__miss / window.__web < 0.01", Eq("true")),
                p("casos conocidos", "window.__muestras", Eq("")),
            ],
            shot: false,
        },
        Scenario {
            name: "autocompletar",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &[
                "const i = listInputs('ingredients')[0]; i.focus(); i.value = '200 g de har'; i.dispatchEvent(new Event('input', { bubbles: true }))",
                "window.__sug = [...pg().querySelectorAll('.le-sug .sug')].map((b) => b.dataset.v).slice(0, 3).join('|'); pg().querySelector('.le-sug .sug').click()",
                "window.__f1 = document.activeElement === listInputs('ingredients')[1]; window.__v1 = pg().querySelectorAll('.le-ing')[0].dataset.line; window.__k1 = pg().querySelector('.le-ing .ing-img').dataset.k; const j = listInputs('ingredients')[1]; j.focus(); j.value = 'huev'; j.dispatchEvent(new Event('input', { bubbles: true }))",
                "pg().querySelector('.le-sug .sug').click(); const r = pg().querySelectorAll('.le-ing')[1]; window.__f2 = document.activeElement === r.querySelector('.le-qty'); window.__u2 = r.querySelector('.le-unit').value",
                "const k = listInputs('ingredients')[2]; k.focus(); k.value = '1 cucharada de az'; k.dispatchEvent(new Event('input', { bubbles: true }))",
            ],
            probes: vec![
                p("sugerencias", "window.__sug", Eq("harina|harina de fuerza|harina de repostería")),
                p("respeta la cantidad", "window.__v1", Eq("200 g de harina")),
                p("con la cantidad ya puesta, sigue a la fila siguiente", "window.__f1", Eq("true")),
                p("al elegir, salta a la cantidad", "window.__f2", Eq("true")),
                p("huevos por unidades", "window.__u2", Eq("ud")),
                p("con su dibujo", "window.__k1", Eq("harina")),
                p("sin cantidad, con mayúscula", "listInputs('ingredients')[1].value", Eq("Huevos")),
                p("sugiere mientras escribes", "pg().querySelectorAll('.le-sug .sug').length > 2", Eq("true")),
            ],
            shot: true,
        },
        Scenario {
            name: "sin-repetidos",
            hash: "#/nevera",
            theme: Some("light"),
            setup: "localStorage.setItem('recetas-nevera', JSON.stringify({ items: ['Huevos', 'Huevos batidos'], basics: true }));",
            steps: &[
                "window.__guardados = pg().querySelectorAll('.nv-chip').length; typeIn(pg().querySelector('.nv-input'), 'cebollas, Cebolla picada'); wait(100)",
            ],
            probes: vec![
                p("la lista no repite ninguno", "(() => { const l = INGREDIENT_SUGGESTIONS.map(ingredientId); return INGREDIENT_SUGGESTIONS.filter((n, i) => l.indexOf(l[i]) !== i).join('|'); })()", Eq("")),
                p("huevos, una sola vez", "suggestIngredients('huev', ['huevos batidos', 'Huevos cocidos', 'huevo']).filter((n) => /^huevos?$|batid|cocid/i.test(n)).join('|')", Eq("huevos")),
                p("quita la preparación", "['huevos ligeramente batidos', 'cebolla grande picada', 'mantequilla a temperatura ambiente', 'plátanos muy maduros', 'agua tibia', '1 huevo batido para pintar'].map(baseIngredient).join('|')", Eq("huevos|cebolla|mantequilla|plátanos|agua|1 huevo")),
                p("respeta los que son otro producto", "['jamón cocido', 'lonchas de jamón cocido', 'caldo de cocido', 'queso fresco', 'queso rallado', 'carne picada', 'tomate frito', 'leche condensada', 'levadura fresca', 'pan rallado', 'garbanzos cocidos', 'nata montada', 'almendra molida', 'harina de fuerza'].filter((n) => baseIngredient(n) !== n).join('|')", Eq("")),
                p("la nevera junta los ya guardados", "window.__guardados", Eq("1")),
                p("y no añade repetidos", "pg().querySelectorAll('.nv-chip').length", Eq("2")),
            ],
            shot: false,
        },
        Scenario {
            name: "pasos-iconos",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &["addRows('steps', ['Precalienta el horno a 180 °C.', 'En una sartén a fuego lento, pocha la cebolla.', 'Pon la vitrocerámica al 6.', 'Extiende la masa con el rodillo.', 'Sofríe las verduras en una olla.', 'Pela y corta las patatas.', 'Escurre la pasta.', 'Deja reposar 1 hora.']); pg().querySelector('[data-list=\"steps\"]').scrollIntoView()"],
            probes: vec![
                p("iconos", "[...pg().querySelectorAll('.le-step .step-img')].map((e) => e.dataset.k).join(',')", Eq("horno,sarten,fuego,rodillo,olla,cuchillo,colador,reposar,cuchara")),
            ],
            shot: true,
        },
        Scenario {
            name: "cocina-icono",
            hash: "#/",
            theme: None,
            setup: "",
            steps: &["openRecipe('Bizcocho de yogur')", "pg().querySelector('.step').scrollIntoView({ block: 'start' })", "window.__fichaPasos = [...pg().querySelectorAll('.step .step-img')].map((e) => e.dataset.k).join(','); click('[data-act=\"cook\"]')", "document.querySelector('.cook-next').click()", "const t = document.querySelector('.cook-track'); t.style.scrollBehavior = 'auto'; t.scrollLeft = t.clientWidth"],
            probes: vec![
                p("iconos en la ficha", "window.__fichaPasos", Eq("horno,varillas,bol,horno")),
                p("icono en cada paso", "[...document.querySelectorAll('.cook-slide .cook-step-ico .step-img')].map((e) => e.dataset.k).join(',')", Eq("horno,varillas,bol,horno")),
            ],
            shot: true,
        },
        Scenario {
            name: "nube-sin-configurar",
            hash: "#/ajustes",
            theme: None,
            setup: "",
            steps: &[],
            probes: vec![
                p("aviso", "pg().textContent.includes('falta conectar Firebase')", Eq("true")),
                p("sin botón de crear", "!!pg().querySelector('[data-act=\"family-create\"]')", Eq("false")),
            ],
            shot: false,
        },
        Scenario {
            name: "nube-crear",
            hash: "#/ajustes",
            theme: Some("light"),
            setup: "window.__fakeCloud = { docs: { 'familias/ABCDE-FGHJK-LMNPQ-RSTUV': { creado: 1 } } }; localStorage.setItem('recetas-familia', 'ABCDE-FGHJK-LMNPQ-RSTUV');",
            steps: &["wait(900)", "pg().querySelector('.sync-row').scrollIntoView({ block: 'center' })"],
            probes: vec![
                p("se conecta con el código guardado", "localStorage.getItem('recetas-familia')", Eq("ABCDE-FGHJK-LMNPQ-RSTUV")),
                p("sube las recetas", "__cloudRecipes().length", Eq("4")),
                p("sin favoritas en la nube", "[...__store.values()].some((d) => 'favorite' in d)", Eq("false")),
                p("conectado", "pg().querySelector('.sync-row b').textContent", Eq("Conectado")),
                p("puede enviar el código", "!!pg().querySelector('[data-act=\"family-share\"]')", Eq("true")),
            ],
            shot: true,
        },
        Scenario {
            name: "nube-unirse",
            hash: "#/ajustes",
            theme: None,
            setup: "window.__fakeCloud = { docs: { 'familias/ABCDE-FGHJK-LMNPQ-RSTUV': { creado: 1 }, 'familias/ABCDE-FGHJK-LMNPQ-RSTUV/recetas/pulpo': {\"title\":\"Pulpo á feira\",\"owner\":\"lorena\",\"category\":\"Principal\",\"emoji\":\"🐙\",\"ingredients\":[\"1 pulpo\",\"Pimentón\"],\"steps\":[\"Cuece el pulpo en una olla 40 minutos.\"],\"created\":1,\"updated\":1} } };",
            steps: &["wait(300)", "click('[data-act=\"family-join\"]')", "document.querySelector('.alert-input').value = 'Código: ABCDE-FGHJK-LMNPQ-RSTUV'; document.querySelector('.alert [data-v=\"1\"]').click()", "wait(900)"],
            probes: vec![
                p("entra al pegar el código", "localStorage.getItem('recetas-familia')", Eq("ABCDE-FGHJK-LMNPQ-RSTUV")),
                p("ve las recetas de la familia", "JSON.parse(localStorage.getItem('recetas-v2')).map((r) => r.title).join('|')", Eq("Pulpo á feira")),
                p("no sube las de ejemplo", "__cloudRecipes().length", Eq("1")),
            ],
            shot: false,
        },
        Scenario {
            name: "nube-recibir",
            hash: "#/",
            theme: Some("light"),
            setup: "window.__fakeCloud = { docs: { 'familias/ABCDE-FGHJK-LMNPQ-RSTUV': { creado: 1 }, 'familias/ABCDE-FGHJK-LMNPQ-RSTUV/recetas/pulpo': {\"title\":\"Pulpo á feira\",\"owner\":\"lorena\",\"category\":\"Principal\",\"emoji\":\"🐙\",\"ingredients\":[\"1 pulpo\",\"Pimentón\"],\"steps\":[\"Cuece el pulpo en una olla 40 minutos.\"],\"created\":1,\"updated\":1} } }; localStorage.setItem('recetas-familia', 'ABCDE-FGHJK-LMNPQ-RSTUV'); localStorage.setItem('recetas-subidas-ABCDE-FGHJK-LMNPQ-RSTUV', '1');",
            steps: &["wait(300)", "__remote('filloas', { title: 'Filloas', owner: 'mari-carmen', category: 'Postre', emoji: '🥞', ingredients: ['2 huevos', '250 ml leche'], steps: ['Bate todo y haz las filloas en una sartén.'], created: 2, updated: 2 })", "wait(300)"],
            probes: vec![
                p("llega la receta de otro iPhone", "[...pg().querySelectorAll('.card .card-name')].map((e) => e.textContent).sort().join('|')", Eq("Filloas|Pulpo á feira")),
                p("con su dueña", "getRecipe('filloas').owner", Eq("mari-carmen")),
            ],
            shot: true,
        },
        Scenario {
            name: "nube-enviar",
            hash: "#/new",
            theme: None,
            setup: "window.__fakeCloud = { docs: { 'familias/ABCDE-FGHJK-LMNPQ-RSTUV': { creado: 1 }, 'familias/ABCDE-FGHJK-LMNPQ-RSTUV/recetas/pulpo': {\"title\":\"Pulpo á feira\",\"owner\":\"lorena\",\"category\":\"Principal\",\"emoji\":\"🐙\",\"ingredients\":[\"1 pulpo\",\"Pimentón\"],\"steps\":[\"Cuece el pulpo en una olla 40 minutos.\"],\"created\":1,\"updated\":1} } }; localStorage.setItem('recetas-familia', 'ABCDE-FGHJK-LMNPQ-RSTUV'); localStorage.setItem('recetas-subidas-ABCDE-FGHJK-LMNPQ-RSTUV', '1');",
            steps: &["wait(300)", "type('.title-input', 'Caldo gallego'); addRows('ingredients', ['200 g grelos', '2 patatas'])", "click('[data-act=\"save\"]')", "wait(400)", "click('[data-act=\"fav\"]')", "wait(300)"],
            probes: vec![
                p("en la nube", "__cloudRecipes().length", Eq("2")),
                p("con quien la creó", "[...__store.values()].find((d) => d.title === 'Caldo gallego').owner", Eq("jorge")),
                p("la favorita no se comparte", "'favorite' in [...__store.values()].find((d) => d.title === 'Caldo gallego')", Eq("false")),
                p("pero se queda en este iPhone", "app.recipes.find((r) => r.title === 'Caldo gallego').favorite", Eq("true")),
            ],
            shot: false,
        },
        Scenario {
            name: "nube-borrar",
            hash: "#/",
            theme: None,
            setup: "window.__fakeCloud = { docs: { 'familias/ABCDE-FGHJK-LMNPQ-RSTUV': { creado: 1 }, 'familias/ABCDE-FGHJK-LMNPQ-RSTUV/recetas/pulpo': {\"title\":\"Pulpo á feira\",\"owner\":\"lorena\",\"category\":\"Principal\",\"emoji\":\"🐙\",\"ingredients\":[\"1 pulpo\",\"Pimentón\"],\"steps\":[\"Cuece el pulpo en una olla 40 minutos.\"],\"created\":1,\"updated\":1} } }; localStorage.setItem('recetas-familia', 'ABCDE-FGHJK-LMNPQ-RSTUV'); localStorage.setItem('recetas-subidas-ABCDE-FGHJK-LMNPQ-RSTUV', '1');",
            steps: &["wait(300)", "openRecipe('Pulpo á feira')", "click('[data-act=\"edit\"]')", "click('[data-act=\"delete\"]')", "document.querySelector('.alert [data-v=\"1\"]').click()", "wait(400)"],
            probes: vec![
                p("borrada en la nube", "__cloudRecipes().length", Eq("0")),
            ],
            shot: false,
        },
        Scenario {
            name: "nube-borrada-fuera",
            hash: "#/",
            theme: None,
            setup: "window.__fakeCloud = { docs: { 'familias/ABCDE-FGHJK-LMNPQ-RSTUV': { creado: 1 }, 'familias/ABCDE-FGHJK-LMNPQ-RSTUV/recetas/pulpo': {\"title\":\"Pulpo á feira\",\"owner\":\"lorena\",\"category\":\"Principal\",\"emoji\":\"🐙\",\"ingredients\":[\"1 pulpo\",\"Pimentón\"],\"steps\":[\"Cuece el pulpo en una olla 40 minutos.\"],\"created\":1,\"updated\":1} } }; localStorage.setItem('recetas-familia', 'ABCDE-FGHJK-LMNPQ-RSTUV'); localStorage.setItem('recetas-subidas-ABCDE-FGHJK-LMNPQ-RSTUV', '1');",
            steps: &["wait(300)", "openRecipe('Pulpo á feira')", "__remote('pulpo', null)", "window.__toast = document.querySelector('.toast')?.textContent || ''"],
            probes: vec![
                p("vuelve al inicio", "location.hash", Eq("#/")),
                p("aviso", "window.__toast", Eq("Esa receta se ha borrado en otro iPhone")),
            ],
            shot: false,
        },
        Scenario {
            name: "categorias",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &[
                "click('[data-act=\"new\"]')",
                "window.__def = [...pg().querySelectorAll('[data-category].on')].map((b) => b.dataset.category).join(','); type('.title-input', 'Empanada'); click('[data-category=\"Cena\"]')",
                "click('[data-category=\"Merienda\"]')",
                "click('[data-category=\"Principal\"]')",
                "window.__sel = [...pg().querySelectorAll('[data-category].on')].map((b) => b.dataset.category).join(','); click('[data-category=\"Merienda\"]')",
                "addRows('ingredients', ['1 masa de empanada', '2 latas de atún']); pg().querySelector('.cat-row').scrollIntoView({ block: 'center' })",
                "window.__on = [...pg().querySelectorAll('[data-category].on')].map((b) => b.dataset.category).join(','); click('[data-act=\"save\"]')",
                "window.__dcat = [...pg().querySelectorAll('.d-cat span')].map((e) => e.textContent).join(','); click('[data-act=\"back\"]')",
                "click('[data-cat=\"Cena\"]')",
                "window.__cena = [...pg().querySelectorAll('.card-name')].map((e) => e.textContent).sort().join(','); click('[data-cat=\"Merienda\"]')",
                "window.__merienda = [...pg().querySelectorAll('.card-name')].map((e) => e.textContent).sort().join(',')",
            ],
            probes: vec![
                p("nueva, sin categoría elegida", "window.__def", Eq("Otro")),
                p("se marcan varias", "window.__sel", Eq("Principal,Merienda,Cena")),
                p("se desmarca", "window.__on", Eq("Principal,Cena")),
                p("en la ficha", "window.__dcat", Eq("Principal,Cena")),
                p("filtro Cena", "window.__cena", Eq("Empanada,Gazpacho andaluz,Tortilla de patatas")),
                p("filtro Merienda", "window.__merienda", Eq("Bizcocho de yogur")),
                p("copias antiguas con una sola", "cleanRecipe({ title: 'x', category: 'Postre' }).categories.join(',')", Eq("Postre")),
                p("«Otro» solo si no hay otra", "cleanRecipe({ title: 'x', categories: ['Otro', 'Cena', 'Cena'] }).categories.join(',')", Eq("Cena")),
            ],
            shot: false,
        },
        Scenario {
            name: "categorias-vista",
            hash: "#/new",
            theme: Some("light"),
            setup: "",
            steps: &["click('[data-category=\"Cena\"]'); click('[data-category=\"Principal\"]'); pg().querySelector('.cat-row').scrollIntoView({ block: 'center' })"],
            probes: vec![p("marcadas", "pg().querySelectorAll('[data-category].on').length", Eq("2"))],
            shot: true,
        },
        Scenario {
            name: "ajustes",
            hash: "#/ajustes",
            theme: None,
            setup: "",
            steps: &["click('[data-theme=\"dark\"]')"],
            probes: vec![
                p("recetas", "pg().querySelector('.stat b').textContent", Eq("4")),
                p("sin «borrar todas»", "!!pg().querySelector('[data-act=\"wipe\"]')", Eq("false")),
                p("tema oscuro", "document.documentElement.dataset.theme", Eq("dark")),
                p("guardado", "localStorage.getItem('recetas-theme')", Eq("dark")),
            ],
            shot: true,
        },
        Scenario {
            name: "oscuro",
            hash: "#/",
            theme: Some("dark"),
            setup: "",
            steps: &[],
            probes: vec![p("tema", "document.documentElement.dataset.theme", Eq("dark"))],
            shot: true,
        },
        Scenario {
            name: "formulario-vista",
            hash: "#/",
            theme: Some("light"),
            setup: "",
            steps: &["click('[data-act=\"new\"]')", "type('.title-input', 'Paella')"],
            probes: vec![p("hoja abierta", "pg().classList.contains('sheet')", Eq("true"))],
            shot: true,
        },
    ]
}

/* ---------- Página de prueba ---------- */

const HELPERS: &str = r#"
window.__errors = [];
// Nube de mentira (en memoria) con la misma interfaz que cloud.js, para probar la sincronización.
if (window.__fakeCloud) {
  window.__store = new Map(Object.entries(window.__fakeCloud.docs || {}));
  const ls = [];
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const notify = () => ls.forEach((l) => {
    const pre = l.path + '/';
    const docs = [...__store].filter(([k]) => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(([k, v]) => ({ id: k.slice(pre.length), data: copy(v) }));
    l.cb(docs, { fromCache: false });
  });
  window.CloudBackend = {
    ready: Promise.resolve(),
    listen(path, cb) { const l = { path, cb }; ls.push(l); setTimeout(notify, 0); return () => ls.splice(ls.indexOf(l), 1); },
    async get(p) { return __store.has(p) ? copy(__store.get(p)) : null; },
    async list(p) { const pre = p + '/'; return [...__store].filter(([k]) => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(([k, v]) => ({ id: k.slice(pre.length), data: copy(v) })); },
    async set(p, d) { __store.set(p, copy(d)); setTimeout(notify, 0); },
    async del(p) { __store.delete(p); setTimeout(notify, 0); },
    reconnect: async () => {},
  };
  window.__remote = (id, data) => { if (data) __store.set(`familias/${localStorage.getItem('recetas-familia')}/recetas/${id}`, data); else __store.delete(`familias/${localStorage.getItem('recetas-familia')}/recetas/${id}`); notify(); };
  window.__cloudRecipes = () => [...__store.keys()].filter((k) => k.includes('/recetas/'));
  navigator.share = async (d) => { window.__shared = d; };
}
addEventListener('error', (e) => __errors.push('error: ' + e.message));
addEventListener('unhandledrejection', (e) => __errors.push('promesa: ' + (e.reason && e.reason.message || e.reason)));
const __ce = console.error.bind(console);
console.error = (...a) => { __errors.push('console.error: ' + a.join(' ')); __ce(...a); };
"#;

fn harness(index: &str, sc: &Scenario) -> String {
    let steps: Vec<String> = sc.steps.iter().map(|s| format!("() => {{ {s}; }}")).collect();
    let probes: Vec<String> = sc
        .probes
        .iter()
        .map(|p| format!("[{:?}, () => ({})]", p.label, p.js))
        .collect();
    let theme = match sc.theme {
        Some(t) => format!("localStorage.setItem('recetas-theme', '{t}');"),
        None => String::new(),
    } + "localStorage.setItem('recetas-usuario', 'jorge');"
        + if window_size(sc.name).1 { "document.documentElement.classList.add('marco');" } else { "" }
        // Las pruebas no tocan la base de datos de verdad (salvo las «real-», que se piden aparte).
        + if sc.name.starts_with("real-") { "" } else { "Object.defineProperty(window, 'FIREBASE_CONFIG', { value: null, writable: false }); " }
        + sc.setup;
    let runner = format!(
        r#"<script>
const pg = () => {{ const p = [...document.querySelectorAll('#pages > .page')].filter((x) => !x.inert); return p[p.length - 1]; }};
const click = (s) => {{ const e = (pg() || document).querySelector(s) || document.querySelector(s); if (!e) throw new Error('no encontrado: ' + s); e.click(); }};
const type = (s, v) => {{ const e = pg().querySelector(s); if (!e) throw new Error('no encontrado: ' + s); e.value = v; e.dispatchEvent(new Event('input', {{ bubbles: true }})); }};
const openRecipe = (name) => {{ const c = [...pg().querySelectorAll('.card')].find((x) => x.querySelector('.card-name').textContent === name); if (!c) throw new Error('sin tarjeta: ' + name); c.click(); }};
let __extra = 0; const wait = (ms) => {{ __extra += ms; }};
const listInputs = (list) => [...pg().querySelectorAll(`.le[data-list="${{list}}"] .le-input`)];
const listValues = (list) => [...pg().querySelectorAll(`.le[data-list="${{list}}"] .le-row`)].map((r) => r.dataset.line).filter(Boolean).join('|');
const typeIn = (el, v) => {{ el.value = v; el.dispatchEvent(new Event('input', {{ bubbles: true }})); }};
const addRows = (list, values) => {{ for (const v of values) {{ const ins = listInputs(list); const inp = ins[ins.length - 1]; inp.value = v; inp.dispatchEvent(new Event('input', {{ bubbles: true }})); }} }};
const paste = (list, text) => {{ const inp = listInputs(list)[0]; inp.focus(); const dt = new DataTransfer(); dt.setData('text/plain', text); inp.dispatchEvent(new ClipboardEvent('paste', {{ clipboardData: dt, bubbles: true, cancelable: true }})); }};
const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', {{ key: k, bubbles: true, cancelable: true }}));
const __steps = [{steps}];
const __probes = [{probes}];
(async () => {{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(900);
  for (const s of __steps) {{
    try {{ s(); }} catch (e) {{ __errors.push('paso: ' + e.message); }}
    await sleep(750 + __extra); __extra = 0;
  }}
  await sleep(600);
  const out = __probes.map(([l, f]) => {{ let v; try {{ v = String(f()); }} catch (e) {{ v = 'ERROR ' + e.message; }} return l + '\t' + v.replace(/\n/g, ' '); }});
  const pre = document.createElement('pre'); pre.id = '__out'; pre.hidden = true;
  pre.textContent = '@@INI@@' + out.join('\n') + '\n__errors\t' + __errors.join(' | ') + '@@FIN@@';
  document.body.append(pre);
}})();
</script>"#,
        steps = steps.join(","),
        probes = probes.join(",")
    );
    let head = format!("<head>\n<script>{theme}{HELPERS}</script>");
    index.replacen("<head>", &head, 1).replacen("</body>", &format!("{runner}\n</body>"), 1)
}

/* ---------- Servidor ---------- */

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "json" | "webmanifest" => "application/manifest+json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        _ => "application/octet-stream",
    }
}

fn serve(root: Arc<PathBuf>, pages: Arc<HashMap<String, String>>) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("no se puede abrir el puerto");
    let port = listener.local_addr().unwrap().port();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (root, pages) = (root.clone(), pages.clone());
            thread::spawn(move || {
                let _ = handle(stream, &root, &pages);
            });
        }
    });
    port
}

fn handle(mut stream: TcpStream, root: &Path, pages: &HashMap<String, String>) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h)? == 0 || h == "\r\n" {
            break;
        }
    }
    let path = line.split_whitespace().nth(1).unwrap_or("/");
    let path = path.split('#').next().unwrap_or("/");
    // La página de prueba se sirve en /?prueba=NOMBRE: así las rutas relativas y los
    // location.replace('#/…') de la app funcionan igual que en la de verdad.
    let (path, query) = path.split_once('?').unwrap_or((path, ""));
    let test = query.strip_prefix("prueba=").and_then(|n| pages.get(n));
    let (status, ctype, body): (&str, &str, Vec<u8>) = if let Some(html) = test.filter(|_| path == "/") {
        ("200 OK", "text/html; charset=utf-8", html.clone().into_bytes())
    } else {
        let rel = if path == "/" { "index.html" } else { path.trim_start_matches('/') };
        let file = root.join(rel);
        if rel.contains("..") || !file.is_file() {
            ("404 Not Found", "text/plain", b"no existe".to_vec())
        } else {
            ("200 OK", content_type(&file), fs::read(&file)?)
        }
    };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    stream.write_all(&body)
}

/* ---------- Edge ---------- */

fn edge_path() -> PathBuf {
    let candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ];
    candidates
        .iter()
        .map(PathBuf::from)
        .find(|p| p.exists())
        .expect("No encuentro Microsoft Edge")
}

/// Cierra los Edge sin ventana que se quedaron abiertos si una comprobación anterior se cortó a medias
/// (solo los de estas pruebas: los que usan la carpeta temporal «recetas-comprobar»).
fn close_stale_edges() {
    let _ = Command::new("powershell")
        .args(["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -match 'recetas-comprobar' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"])
        .output();
}

/// Tamaño de la ventana y si va con marco de iPhone: «ancho-…» es un ordenador, «tablet-…» un iPad.
fn window_size(name: &str) -> (&'static str, bool) {
    if name.starts_with("ancho-") {
        ("1280,860", false)
    } else if name.starts_with("tablet-") {
        ("834,1112", false)
    } else {
        ("820,960", true) // con marco de iPhone (393 px)
    }
}

fn run_edge(edge: &Path, profile: &Path, url: &str, extra: &[String], size: &str) -> String {
    let _ = fs::remove_dir_all(profile);
    let mut cmd = Command::new(edge);
    cmd.args([
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--hide-scrollbars",
        &format!("--window-size={size}"),
        "--virtual-time-budget=40000",
        &format!("--user-data-dir={}", profile.display()),
    ]);
    cmd.args(extra);
    cmd.arg(url);
    let out = cmd.output().expect("no se pudo abrir Edge");
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn unescape(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
}

fn parse_out(dom: &str) -> Option<HashMap<String, String>> {
    // La última aparición: la primera está en el propio código del script.
    let start = dom.rfind("@@INI@@")? + 7;
    let rest = &dom[start..];
    let end = rest.find("@@FIN@@")?;
    let text = unescape(&rest[..end]);
    if std::env::args().any(|a| a == "--ver") {
        eprintln!("--- salida en crudo ---\n{text:?}");
    }
    Some(
        text.lines()
            .filter_map(|l| l.split_once('\t'))
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect(),
    )
}

/* ---------- Principal ---------- */

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let shots = args.iter().any(|a| a == "--capturas");
    let only: Vec<&String> = args.iter().filter(|a| !a.starts_with("--")).collect();

    let here = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let root = here.join("..").join("..").canonicalize().expect("carpeta de la app");
    let index = fs::read_to_string(root.join("index.html")).expect("falta index.html");
    let all = scenarios();
    // Las «real-» usan la base de datos de verdad: solo si se piden por su nombre.
    let selected: Vec<&Scenario> = all
        .iter()
        .filter(|s| if only.is_empty() { !s.name.starts_with("real-") } else { only.iter().any(|o| *o == s.name) })
        .collect();

    let pages: HashMap<String, String> = selected
        .iter()
        .map(|s| (s.name.to_string(), harness(&index, s)))
        .collect();
    let port = serve(Arc::new(root.clone()), Arc::new(pages));
    let edge = edge_path();
    let tmp = std::env::temp_dir().join("recetas-comprobar");
    let shot_dir = here.join("capturas");
    if shots {
        let _ = fs::create_dir_all(&shot_dir);
    }

    close_stale_edges();
    println!("Comprobando la app ({} escenarios)…\n", selected.len());
    let t0 = Instant::now();

    // Como mucho unos pocos navegadores a la vez (antes se abrían todos de golpe y el PC se ahogaba).
    let workers = thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(2).clamp(2, 4);
    let next = std::sync::atomic::AtomicUsize::new(0);
    let slots: std::sync::Mutex<Vec<Option<(String, Vec<String>, Vec<String>)>>> = std::sync::Mutex::new(vec![None; selected.len()]);
    let run_one = |sc: &Scenario| {
                let (edge, tmp, shot_dir) = (&edge, &tmp, &shot_dir);
                {
                    let url = format!("http://127.0.0.1:{port}/?prueba={}{}", sc.name, sc.hash);
                    let dom = run_edge(edge, &tmp.join(sc.name), &url, &["--dump-dom".into()], window_size(sc.name).0);
                    let mut ok = Vec::new();
                    let mut bad = Vec::new();
                    match parse_out(&dom) {
                        None => bad.push("la página no terminó (no hay resultados)".into()),
                        Some(vals) => {
                            for pr in &sc.probes {
                                let got = vals.get(pr.label).cloned().unwrap_or_else(|| "(sin valor)".into());
                                let pass = match pr.expect {
                                    Expect::Eq(e) => got == e,
                                    Expect::Has(e) => got.contains(e),
                                };
                                let want = match pr.expect {
                                    Expect::Eq(e) => format!("= {e:?}"),
                                    Expect::Has(e) => format!("contiene {e:?}"),
                                };
                                if pass {
                                    ok.push(pr.label.to_string());
                                } else {
                                    bad.push(format!("{}: {:?} (esperaba {want})", pr.label, got));
                                }
                            }
                            let errs = vals.get("__errors").cloned().unwrap_or_default();
                            if !errs.trim().is_empty() {
                                bad.push(format!("errores de JavaScript: {errs}"));
                            }
                        }
                    }
                    if shots && sc.shot {
                        let file = shot_dir.join(format!("{}.png", sc.name));
                        let prof = tmp.join(format!("{}-shot", sc.name));
                        run_edge(edge, &prof, &url, &[format!("--screenshot={}", file.display())], window_size(sc.name).0);
                    }
                    (sc.name.to_string(), ok, bad)
                }
    };
    thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let Some(sc) = selected.get(i) else { break };
                let r = run_one(sc);
                slots.lock().unwrap()[i] = Some(r);
            });
        }
    });
    let results: Vec<(String, Vec<String>, Vec<String>)> = slots.into_inner().unwrap().into_iter().flatten().collect();

    let mut failed = 0;
    for (name, ok, bad) in &results {
        if bad.is_empty() {
            println!("  ✓ {name} ({} comprobaciones)", ok.len());
        } else {
            failed += 1;
            println!("  ✗ {name}");
            for b in bad {
                println!("      - {b}");
            }
        }
    }
    println!("\n{} de {} escenarios bien · {:.1} s", results.len() - failed, results.len(), t0.elapsed().as_secs_f32());
    if shots {
        println!("Capturas en {}", shot_dir.display());
    }
    let _ = fs::remove_dir_all(&tmp);
    if failed > 0 {
        std::process::exit(1);
    }
}
