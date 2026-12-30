// Programa de Mac del editor de sprites: arranca servir.cjs y enseña el editor en su ventana.
// Se construye con mac/construir.sh. Si el servidor ya está en marcha en el 8091, usa ese. EDITOR_PUERTO cambia el puerto (para pruebas).
import Cocoa
import WebKit
import UniformTypeIdentifiers

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, WKScriptMessageHandler, NSMenuItemValidation {
    var window: NSWindow!, web: WKWebView!, server: Process?, port = ProcessInfo.processInfo.environment["EDITOR_PUERTO"] ?? "8091", output = "", opened = false, quitting = false
    var on: [String: Bool] = [:], check: [String: Bool] = [:], playing = true, ready = false
    let people = NSMenu(title: "Personajes")

    func applicationDidFinishLaunching(_ n: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false   // sin opciones de pestañas en los menús
        menu()
        let conf = WKWebViewConfiguration(); conf.userContentController.add(self, name: "editor")
        web = WKWebView(frame: .zero, configuration: conf)
        web.uiDelegate = self; web.navigationDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 1000), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Editor de sprites"; window.contentView = web; window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 420, height: 500); window.collectionBehavior = .fullScreenPrimary
        window.center(); window.setFrameAutosaveName("editor"); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
        var r = URLRequest(url: URL(string: "http://localhost:\(port)/local")!); r.timeoutInterval = 2
        URLSession.shared.dataTask(with: r) { d, _, _ in
            let ours = d.flatMap { String(data: $0, encoding: .utf8) }?.contains("\"local\":true") == true
            DispatchQueue.main.async { ours ? self.show("http://localhost:\(self.port)") : self.start() }
        }.resume()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { quitting = true; server?.terminate() }

    // La carpeta del editor: la guardada al construir o, si se ha movido todo junto, buscando desde donde esté el programa.
    func folder() -> URL? {
        let fm = FileManager.default, ok = { (u: URL) in fm.fileExists(atPath: u.appendingPathComponent("servir.cjs").path) }
        if let p = Bundle.main.object(forInfoDictionaryKey: "EditorPath") as? String, ok(URL(fileURLWithPath: p)) { return URL(fileURLWithPath: p) }
        var d = Bundle.main.bundleURL.deletingLastPathComponent()
        while d.path != "/" {
            for s in ["Game/tools/editor-sprites", "tools/editor-sprites", "editor-sprites", "."] { let u = d.appendingPathComponent(s).standardizedFileURL; if ok(u) { return u } }
            d.deleteLastPathComponent()
        }
        return nil
    }
    func node() -> String? {
        let saved = Bundle.main.object(forInfoDictionaryKey: "NodePath") as? String
        return [saved, "/usr/local/bin/node", "/opt/homebrew/bin/node"].compactMap { $0 }.first { FileManager.default.isExecutableFile(atPath: $0) }
    }
    func start() {
        guard let dir = folder() else { return fail("No encuentro la carpeta del editor.", "¿Está conectado el disco «Samsung T7»? Conéctalo y vuelve a abrir el programa.") }
        guard let bin = node() else { return fail("Falta Node.", "El editor necesita Node para guardar en el juego. Instálalo desde nodejs.org y vuelve a abrir el programa.") }
        let p = Process(), pipe = Pipe()
        p.executableURL = URL(fileURLWithPath: bin); p.arguments = [dir.appendingPathComponent("servir.cjs").path, port]; p.currentDirectoryURL = dir
        p.standardOutput = pipe; p.standardError = pipe
        pipe.fileHandleForReading.readabilityHandler = { h in
            let s = String(data: h.availableData, encoding: .utf8) ?? ""; if s.isEmpty { h.readabilityHandler = nil; return }
            DispatchQueue.main.async {
                self.output += s
                // El servidor dice en qué puerto ha quedado (si el 8091 está ocupado, usa el siguiente).
                if !self.opened, let r = self.output.range(of: #"http://localhost:\d+(?=\s)"#, options: .regularExpression) { self.show(String(self.output[r])) }
            }
        }
        p.terminationHandler = { _ in DispatchQueue.main.async { if !self.quitting { self.fail("El servidor del editor se ha parado.", self.output.isEmpty ? "Vuelve a abrir el programa." : String(self.output.suffix(400))) } } }
        do { try p.run(); server = p } catch { fail("No se ha podido arrancar el editor.", error.localizedDescription) }
    }
    func show(_ url: String) { opened = true; web.load(URLRequest(url: URL(string: url)!, cachePolicy: .reloadIgnoringLocalCacheData)) }
    func fail(_ title: String, _ text: String) { let a = NSAlert(); a.messageText = title; a.informativeText = text; a.runModal(); quitting = true; NSApp.terminate(nil) }

    // «Abrir archivo» y las descargas (PNG) necesitan ventanas del Mac.
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection; o.canChooseDirectories = false
        o.beginSheetModal(for: window) { done($0 == .OK ? o.urls : nil) }
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler done: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) { done(a.shouldPerformDownload ? .download : .allow) }
    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping @MainActor @Sendable (URL?) -> Void) {
        let s = NSSavePanel(); s.nameFieldStringValue = name
        s.beginSheetModal(for: window) { ok in
            guard ok == .OK, let u = s.url else { return done(nil) }
            try? FileManager.default.removeItem(at: u); done(u)      // el panel ya ha preguntado si se reemplaza
        }
    }

    // Lo que manda la página: qué opciones valen, cuáles llevan marca y si hay cambios sin guardar.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any] else { return }
        on = d["on"] as? [String: Bool] ?? [:]; check = d["check"] as? [String: Bool] ?? [:]; playing = d["playing"] as? Bool ?? true; ready = true
        showPeople(d["chars"] as? [[String: Any]] ?? [], d["char"] as? Int ?? 0, d["anim"] as? String ?? "")
        let edited = d["edited"] as? Bool ?? false
        window.isDocumentEdited = edited; window.subtitle = edited ? "Cambios sin guardar en el juego" : ""
    }
    // Edición > Personajes: cada personaje despliega sus animaciones; elegir una lo abre por ella.
    func showPeople(_ chars: [[String: Any]], _ now: Int, _ anim: String) {
        people.removeAllItems()
        for (n, c) in chars.enumerated() {
            let name = c["name"] as? String ?? "", i = NSMenuItem(title: name, action: nil, keyEquivalent: ""), m = NSMenu(title: name)
            func add(_ t: String, _ order: [String], _ on: Bool) { let x = NSMenuItem(title: t, action: #selector(command(_:)), keyEquivalent: ""); x.target = self; x.representedObject = order; x.state = on ? .on : .off; m.addItem(x) }
            add("Seleccionar «\(name)»", ["personaje", String(n)], n == now); m.addItem(.separator())
            for a in c["anims"] as? [String] ?? [] { add(a, ["personaje", String(n), a], n == now && a == anim) }
            i.submenu = m; i.state = n == now ? .on : .off; people.addItem(i)
        }
    }
    func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) { ready = false }

    // ---------- Menús ----------
    // Cada opción lleva en representedObject la orden de MENU en app.js.
    @objc func command(_ i: NSMenuItem) {
        let order = i.representedObject as? [String] ?? [i.representedObject as? String].compactMap { $0 }
        guard let k = order.first else { return }
        web.callAsyncJavaScript("return window.editorMenu(...order)", arguments: ["order": order], in: nil, in: .page) { r in
            guard case .success(let v) = r, v as? Bool == false else { return }
            let text = ["deshacer": Selector(("undo:")), "rehacer": Selector(("redo:")), "copiar": #selector(NSText.copy(_:)), "pegar": #selector(NSText.paste(_:)), "todo": #selector(NSText.selectAll(_:))]
            if let s = text[k] { NSApp.sendAction(s, to: nil, from: i) }
        }
    }
    @objc func openFile() { choose(["js"], "Elige un archivo sprite-data.js", "open") }
    @objc func openPng() { choose(["png"], "Elige un PNG con celdas de 80×80 y una fila por dirección", "pngIn") }
    func choose(_ ext: [String], _ text: String, _ input: String) {
        let o = NSOpenPanel(); o.message = text; o.allowedContentTypes = ext.compactMap { UTType(filenameExtension: $0) }
        o.beginSheetModal(for: window) { if $0 == .OK, let u = o.url { self.give(u, input) } }
    }
    // Entrega el archivo elegido a la casilla de la página, como si se hubiera elegido allí.
    func give(_ u: URL, _ input: String) {
        guard let d = try? Data(contentsOf: u) else { return }
        web.callAsyncJavaScript("const b = Uint8Array.from(atob(data), c => c.charCodeAt(0)), t = new DataTransfer(), i = document.getElementById(id); t.items.add(new File([b], name)); i.files = t.files; i.dispatchEvent(new Event('change'))",
            arguments: ["data": d.base64EncodedString(), "name": u.lastPathComponent, "id": input], in: nil, in: .page) { _ in }
    }
    func validateMenuItem(_ i: NSMenuItem) -> Bool {
        if i.action == #selector(reload) { return opened }
        guard ready else { return false }
        guard let k = i.representedObject as? String else { return true }
        i.state = check[k] == true ? .on : .off
        if k == "reproducir" { i.title = playing ? "Pausar" : "Reproducir" }
        return on[k] ?? true
    }
    func menu() {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu { let m = NSMenu(title: title); items.forEach(m.addItem); let i = NSMenuItem(); i.submenu = m; bar.addItem(i); return m }
        func item(_ t: String, _ s: Selector, _ k: String = "", _ target: AnyObject? = nil, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = NSMenuItem(title: t, action: s, keyEquivalent: k); i.target = target; i.keyEquivalentModifierMask = mods; return i }
        func cmd(_ t: String, _ order: String, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = item(t, #selector(command(_:)), k, self, mods); i.representedObject = order; return i }
        let sep = NSMenuItem.separator
        _ = add("Editor de sprites", [item("Acerca de Editor de sprites", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), sep(), item("Ocultar Editor de sprites", #selector(NSApplication.hide(_:)), "h"), item("Ocultar otros", #selector(NSApplication.hideOtherApplications(_:)), "h", nil, [.command, .option]), sep(), item("Salir de Editor de sprites", #selector(NSApplication.terminate(_:)), "q")])
        _ = add("Archivo", [item("Abrir archivo…", #selector(openFile), "o", self), sep(), cmd("Guardar en el juego", "guardar", "s"), sep(), item("Traer PNG…", #selector(openPng), "i", self), cmd("Descargar PNG…", "descargarPng", "e"), sep(), item("Cerrar", #selector(NSWindow.performClose(_:)), "w")])
        let who = NSMenuItem(title: "Personajes", action: nil, keyEquivalent: ""); who.submenu = people
        _ = add("Edición", [cmd("Deshacer", "deshacer", "z"), cmd("Rehacer", "rehacer", "z", [.command, .shift]), sep(), cmd("Copiar", "copiar", "c"), cmd("Pegar", "pegar", "v"), cmd("Seleccionar todo", "todo", "a"), sep(), who, cmd("Nuevo personaje…", "persNuevo"), cmd("Asignar animaciones…", "persAsignar"), cmd("Cambiar nombre…", "persNombre"), cmd("Borrar personaje…", "persBorrar")])
        _ = add("Animación", [cmd("Pausar", "reproducir", "p"), sep(), cmd("Nueva…", "animNueva", "n"), cmd("Cambiar nombre…", "animNombre"), cmd("Subir en la lista", "animSubir"), cmd("Bajar en la lista", "animBajar"), cmd("Borrar animación…", "animBorrar")])
        _ = add("Dibujo", [cmd("Nuevo dibujo vacío", "dibujoVacio", "n", [.command, .shift]), cmd("Duplicar", "duplicar", "d"), cmd("Mover un puesto antes", "antes"), cmd("Mover un puesto después", "despues"), cmd("Borrar dibujo", "borrar"), sep(), cmd("Copiar la dirección opuesta en espejo", "espejo")])
        _ = add("Ver", [cmd("Dibujar", "dibujar", "1"), cmd("Muñeco", "muneco", "2"), cmd("Crear animación", "crear", "3"), sep(), cmd("Rejilla", "rejilla", "g"), cmd("Papel cebolla", "cebolla", "l"), sep(), cmd("Acercar", "acercar", "+"), cmd("Alejar", "alejar", "-"), cmd("Ajustar al jugador", "ajustar", "9"), cmd("Ver todo", "verTodo", "0"), sep(), item("Recargar", #selector(reload), "r", self), item("Pantalla completa", #selector(NSWindow.toggleFullScreen(_:)), "f", nil, [.command, .control])])
        NSApp.windowsMenu = add("Ventana", [item("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m")])
        NSApp.mainMenu = bar
    }
    @objc func reload() { web.reloadFromOrigin() }
}

let app = NSApplication.shared, delegate = App()
app.setActivationPolicy(.regular); app.delegate = delegate; app.run()
