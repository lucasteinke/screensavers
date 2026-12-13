// Baut die Bildschirmschoner. Aufruf über go-task (Taskfile.yml):
//
//	go run . assets   lädt three.js, Texturen, HDRIs, 3D-Modelle und Tierfotos nach ./assets
//	go run . build    macOS: ./build/*.saver, Linux: ./build/plasma/* (Hintergrund für KDE Plasma 6)
//	go run . site     statische Seite nach ./_site (Live-Vorschau, z. B. GitHub Pages)
//	go run . credits  schreibt CREDITS.md: Quelle und Lizenz jedes Assets
//	go run . serve    liefert die Szenen für den Browser (http://localhost:8377/#scene=maze)
//	go run . run maze öffnet eine Szene direkt im Browser, ohne Installation
//
// Swift bleibt nur, wo macOS es verlangt: Saver.swift (ScreenSaver-Klasse) und cutout.swift (Vision,
// stellt die Tiere frei). Die freigestellten Fotos liegen im Repo (photos/), Linux braucht kein Swift.
package main

import (
	"archive/tar"
	"bufio"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"image/jpeg"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

const (
	// three.js r159: letzte Version mit klassischem Build (ohne ES-Module, die über file:// heikel sind)
	threeURL = "https://registry.npmjs.org/three/-/three-0.159.0.tgz"
	threeSHA = "eCmhlLGbBgucuo4VEA9IO3Qpc7dh8Bd4VKzr7WfW4+8hMcIfoAVi1ev0pJYN9PTTsCslbcKgBwr2wNZ1EvLInA=="
	agent    = "screensaver-asset-fetch/1.0 (personal)"
	addr     = "localhost:8377"
)

// Szene (Dateiname in web/) und Name des Schoners.
var savers = []struct{ scene, name string }{
	{"pipes", "Rohre"}, {"maze", "Labyrinth"}, {"aquarium", "Aquarium"}, {"aviary", "Vogelgarten"},
}

func main() {
	log.SetFlags(0)
	if len(os.Args) < 2 {
		log.Fatal("Aufruf: go run . assets|build [saver|plasma]|site|credits|serve|run [szene]")
	}
	var err error
	switch os.Args[1] {
	case "assets":
		err = assets()
	case "build":
		target := map[string]string{"darwin": "saver", "linux": "plasma"}[runtime.GOOS]
		if len(os.Args) > 2 {
			target = os.Args[2]
		}
		switch target {
		case "saver":
			err = buildSavers()
		case "plasma":
			err = buildPlasma()
		default:
			err = fmt.Errorf("kein Ziel für %s (saver oder plasma angeben)", runtime.GOOS)
		}
	case "site":
		err = site()
	case "credits":
		err = credits()
	case "serve":
		err = serve()
	case "run":
		scene := "pipes"
		if len(os.Args) > 2 {
			scene = os.Args[2]
		}
		if !exists("web/" + scene + ".js") {
			log.Fatalf("Szene %q gibt es nicht (pipes, maze, aquarium, aviary)", scene)
		}
		go func() { // Server braucht einen Moment
			time.Sleep(300 * time.Millisecond)
			opener := map[string]string{"darwin": "open"}[runtime.GOOS]
			if opener == "" {
				opener = "xdg-open"
			}
			run(opener, "http://"+addr+"/#scene="+scene)
		}()
		err = serve()
	default:
		err = fmt.Errorf("unbekannt: %s", os.Args[1])
	}
	if err != nil {
		log.Fatal(err)
	}
}

// ---------------------------------------------------------------- Szenen lesen

var (
	rePBR   = regexp.MustCompile(`pbr\('(\w+)'`)
	reEnv   = regexp.MustCompile(`'env/(\w+)\.jpg'`)
	rePhoto = regexp.MustCompile(`(?m)^    (\w+): +\{ name:`)
	reModel = regexp.MustCompile(`model: '(\w+)'`)
)

// needs liest aus dem Quelltext einer Szene, welche Texturen, HDRIs, Fotos und 3D-Modelle sie lädt.
func needs(js string) (tex, env, photos, models []string) {
	return matches(rePBR, js), matches(reEnv, js), matches(rePhoto, js), matches(reModel, js)
}

func matches(re *regexp.Regexp, s string) []string {
	var out []string
	seen := map[string]bool{}
	for _, m := range re.FindAllStringSubmatch(s, -1) {
		if !seen[m[1]] {
			seen[m[1]] = true
			out = append(out, m[1])
		}
	}
	return out
}

func sceneNeeds(scene string) (tex, env, photos, models []string, err error) {
	js, err := os.ReadFile("web/" + scene + ".js")
	if err != nil {
		return nil, nil, nil, nil, err
	}
	tex, env, photos, models = needs(string(js))
	return
}

// ---------------------------------------------------------------- assets

func exists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.Size() > 0
}

// get lädt url nach path (übersprungen, wenn schon da); bei 429/5xx wartet es und versucht es erneut.
func get(rawURL, path string) error {
	if exists(path) {
		return nil
	}
	for try := 0; ; try++ {
		req, _ := http.NewRequest("GET", rawURL, nil)
		req.Header.Set("User-Agent", agent)
		resp, err := http.DefaultClient.Do(req)
		if err == nil && resp.StatusCode == 200 {
			defer resp.Body.Close()
			tmp := path + ".part"
			f, err := os.Create(tmp)
			if err != nil {
				return err
			}
			_, err = io.Copy(f, resp.Body)
			if cerr := f.Close(); err == nil {
				err = cerr
			}
			if err != nil {
				os.Remove(tmp)
				return fmt.Errorf("%s: %w", rawURL, err)
			}
			fmt.Println("geladen:", path)
			return os.Rename(tmp, path)
		}
		if err == nil {
			resp.Body.Close()
			err = errors.New(resp.Status)
			if resp.StatusCode != 429 && resp.StatusCode < 500 {
				try = 5
			}
		}
		if try >= 5 {
			return fmt.Errorf("%s: %w", rawURL, err)
		}
		time.Sleep(4 * time.Second)
	}
}

func assets() error {
	for _, d := range []string{"tex", "env", "raw"} {
		if err := os.MkdirAll("assets/"+d, 0o755); err != nil {
			return err
		}
	}
	if err := three(); err != nil {
		return err
	}
	texSet, envSet, modelSet := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, s := range savers {
		tex, env, _, models, err := sceneNeeds(s.scene)
		if err != nil {
			return err
		}
		for _, m := range models {
			modelSet[m] = true
		}
		for _, t := range tex {
			texSet[t] = true
		}
		for _, e := range env {
			envSet[e] = true
		}
	}
	for id := range texSet {
		if err := texture(id); err != nil {
			return err
		}
	}
	for id := range envSet {
		if err := hdri(id); err != nil {
			return err
		}
	}
	for id := range modelSet {
		if err := modelAsset(id); err != nil {
			return err
		}
	}
	return photos()
}

func three() error {
	const out = "assets/three.min.js"
	if exists(out) {
		return nil
	}
	tgz := "assets/raw/three.tgz"
	if err := get(threeURL, tgz); err != nil {
		return err
	}
	data, err := os.ReadFile(tgz)
	if err != nil {
		return err
	}
	if sum := sha512.Sum512(data); base64.StdEncoding.EncodeToString(sum[:]) != threeSHA {
		os.Remove(tgz)
		return errors.New("three.tgz: Prüfsumme falsch")
	}
	gz, err := gzip.NewReader(strings.NewReader(string(data)))
	if err != nil {
		return err
	}
	for tr := tar.NewReader(gz); ; {
		h, err := tr.Next()
		if err != nil {
			return fmt.Errorf("three.min.js nicht im Archiv: %w", err)
		}
		if h.Name == "package/build/three.min.js" {
			js, err := io.ReadAll(tr)
			if err != nil {
				return err
			}
			os.Remove(tgz)
			return os.WriteFile(out, js, 0o644)
		}
	}
}

// texture lädt Farbe, Normalen, arm (AO/Rauheit/Metall) und Höhen (Relief) in 2K. Die Dateinamen schwanken
// bei Poly Haven (diff/diffuse), darum die Adressen aus der API.
func texture(id string) error {
	maps := map[string]string{"Diffuse": "diff", "nor_gl": "nor", "arm": "arm", "Displacement": "disp"}
	missing := false
	for _, n := range maps {
		missing = missing || !exists(fmt.Sprintf("assets/tex/%s_%s.jpg", id, n))
	}
	if !missing {
		return nil
	}
	var files map[string]map[string]map[string]struct{ URL string }
	if err := getJSON("https://api.polyhaven.com/files/"+id, &files); err != nil {
		return err
	}
	for k, n := range maps {
		u := files[k]["2k"]["jpg"].URL
		if u == "" {
			return fmt.Errorf("Poly Haven: %s hat keine Karte %s", id, k)
		}
		if err := get(u, fmt.Sprintf("assets/tex/%s_%s.jpg", id, n)); err != nil {
			return err
		}
	}
	return nil
}

func getJSON(u string, v any) error {
	req, _ := http.NewRequest("GET", u, nil)
	req.Header.Set("User-Agent", agent)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s: %s", u, resp.Status)
	}
	return json.NewDecoder(resp.Body).Decode(v)
}

// hdri lädt das Rundumfoto (8K, ~50 MB) und halbiert es auf 4K.
func hdri(id string) error {
	out := "assets/env/" + id + ".jpg"
	if exists(out) {
		return nil
	}
	raw := "assets/raw/" + id + ".jpg"
	if err := get("https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/"+id+".jpg", raw); err != nil {
		return err
	}
	f, err := os.Open(raw)
	if err != nil {
		return err
	}
	defer f.Close()
	src, err := jpeg.Decode(bufio.NewReader(f))
	if err != nil {
		return fmt.Errorf("%s: %w", raw, err)
	}
	o, err := os.Create(out)
	if err != nil {
		return err
	}
	if err := jpeg.Encode(o, halve(src), &jpeg.Options{Quality: 85}); err != nil {
		o.Close()
		os.Remove(out)
		return err
	}
	fmt.Println("verkleinert:", out)
	os.Remove(raw)
	return o.Close()
}

// halve halbiert Breite und Höhe (Mittel aus je 2×2 Pixeln).
func halve(src image.Image) *image.RGBA {
	b := src.Bounds()
	in := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(in, in.Bounds(), src, b.Min, draw.Src)
	w, h := b.Dx()/2, b.Dy()/2
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		r0, r1 := in.Pix[2*y*in.Stride:], in.Pix[(2*y+1)*in.Stride:]
		for x := 0; x < w; x++ {
			for c := 0; c < 4; c++ {
				i := 8*x + c
				out.Pix[y*out.Stride+4*x+c] = uint8((uint(r0[i]) + uint(r0[i+4]) + uint(r1[i]) + uint(r1[i+4]) + 2) / 4)
			}
		}
	}
	return out
}

// photos lädt die Fotos aus photos.tsv von Wikimedia Commons und stellt die Tiere frei.
func photos() error {
	f, err := os.Open("photos.tsv")
	if err != nil {
		return err
	}
	defer f.Close()
	failed := 0
	for sc := bufio.NewScanner(f); sc.Scan(); {
		col := strings.Split(sc.Text(), "\t")
		if strings.HasPrefix(col[0], "#") || len(col) < 2 {
			continue
		}
		raw, png := "assets/raw/"+col[0]+".jpg", "photos/"+col[0]+".png"
		if exists(png) {
			continue
		}
		if runtime.GOOS != "darwin" {
			return fmt.Errorf("%s fehlt: Freistellen geht nur unter macOS (Vision); die fertigen Fotos gehören ins Repo", png)
		}
		if !exists("assets/cutout") {
			if err := run("swiftc", "-O", "-o", "assets/cutout", "cutout.swift"); err != nil {
				return err
			}
		}
		if !exists(raw) {
			if err := get("https://commons.wikimedia.org/wiki/Special:FilePath/"+url.PathEscape(col[1])+"?width=1600", raw); err != nil {
				return err
			}
			time.Sleep(time.Second) // Wikimedia drosselt sonst
		}
		if err := run("assets/cutout", raw, png); err != nil {
			fmt.Println("freistellen fehlgeschlagen:", col[0])
			failed++
		}
	}
	if failed > 0 {
		return fmt.Errorf("%d Fotos nicht freigestellt (anderes Foto in photos.tsv eintragen)", failed)
	}
	return nil
}

func run(name string, args ...string) error {
	cmd := exec.Command(name, args...)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	return cmd.Run()
}

// ---------------------------------------------------------------- build

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>tech.genovate.saver.%[1]s</string>
  <key>CFBundleName</key><string>%[2]s</string>
  <key>CFBundleExecutable</key><string>%[3]s</string>
  <key>CFBundlePackageType</key><string>BNDL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>NSPrincipalClass</key><string>%[3]s.Saver</string>
  <key>SaverScene</key><string>%[1]s</string>
</dict></plist>
`

// sceneFiles nennt alles, was eine Szene zur Laufzeit braucht: Quelle -> Pfad unterhalb der Seite.
// Nur die Dateien, die die Szene im Quelltext nennt.
func sceneFiles(scene string) (map[string]string, error) {
	tex, env, photos, models, err := sceneNeeds(scene)
	if err != nil {
		return nil, err
	}
	files := map[string]string{
		"web/index.html":       "index.html",
		"web/" + scene + ".js": scene + ".js",
		"assets/three.min.js":  "three.min.js",
	}
	for _, id := range tex {
		for _, m := range []string{"diff", "nor", "arm", "disp"} {
			n := fmt.Sprintf("assets/tex/%s_%s.jpg", id, m)
			files[n] = n
		}
	}
	for _, id := range env {
		files["assets/env/"+id+".jpg"] = "assets/env/" + id + ".jpg"
	}
	for _, id := range models {
		all, _ := filepath.Glob("assets/models/" + id + "/*")
		if len(all) == 0 {
			return nil, fmt.Errorf("Modell %s fehlt (erst: task assets)", id)
		}
		for _, f := range all {
			files[f] = f
		}
	}
	for _, k := range photos {
		all, _ := filepath.Glob("photos/" + k + "-*.png") // Stamm- und Flugfotos
		for _, f := range append(all, "photos/"+k+".png") {
			files[f] = "assets/photo/" + filepath.Base(f)
		}
	}
	return files, nil
}

// copyScene kopiert die Dateien einer Szene nach dir.
func copyScene(scene, dir string) error {
	files, err := sceneFiles(scene)
	if err != nil {
		return err
	}
	for from, to := range files {
		if err := copyFile(from, filepath.Join(dir, to)); err != nil {
			return fmt.Errorf("%w (erst: task assets)", err)
		}
	}
	return nil
}

// buildSavers baut die macOS-Bildschirmschoner.
func buildSavers() error {
	for _, s := range savers {
		mod := s.name + "Saver" // eigener Modulname je Schoner, damit sich die Klassen nicht in die Quere kommen
		bundle := "build/" + s.name + ".saver"
		if err := os.RemoveAll(bundle); err != nil {
			return err
		}
		if err := copyScene(s.scene, bundle+"/Contents/Resources"); err != nil {
			return err
		}
		if err := os.WriteFile(bundle+"/Contents/Info.plist", fmt.Appendf(nil, plist, s.scene, s.name, mod), 0o644); err != nil {
			return err
		}
		bin := bundle + "/Contents/MacOS/" + mod
		if err := os.MkdirAll(filepath.Dir(bin), 0o755); err != nil {
			return err
		}
		if err := run("swiftc", "-O", "-module-name", mod, "-emit-library", "-o", bin, "Saver.swift", "-framework", "ScreenSaver", "-framework", "WebKit"); err != nil {
			return err
		}
		if err := exec.Command("codesign", "-s", "-", "--force", bundle).Run(); err != nil {
			return fmt.Errorf("codesign %s: %w", bundle, err)
		}
		fmt.Println(bundle)
	}
	return nil
}

// Hintergrundbild-Plugin für KDE Plasma 6: zeigt die Szene in einer WebEngineView.
// Es lässt sich als Desktop-Hintergrund und als Hintergrund des Sperrbildschirms wählen
// (Plasma 6 kennt keine Bildschirmschoner mehr).
const plasmaQML = `import QtQuick
import QtWebEngine
import org.kde.plasma.plasmoid

WallpaperItem {
    WebEngineView {
        anchors.fill: parent
        backgroundColor: "black"
        // Texturen liegen neben der Seite; WebGL darf sie nur laden, wenn lokale Seiten lokale Dateien lesen dürfen
        settings.localContentCanAccessFileUrls: true
        settings.localContentCanAccessRemoteUrls: false
        url: Qt.resolvedUrl("../web/index.html") + "#scene=%s&cap=60"
    }
}
`

func buildPlasma() error {
	for _, s := range savers {
		id := "tech.genovate.saver." + s.scene
		dir := "build/plasma/" + id
		if err := os.RemoveAll(dir); err != nil {
			return err
		}
		if err := copyScene(s.scene, dir+"/contents/web"); err != nil {
			return err
		}
		meta, _ := json.MarshalIndent(map[string]any{
			"KPackageStructure": "Plasma/Wallpaper",
			"KPlugin": map[string]any{
				"Id": id, "Name": s.name, "Description": "3D-Szene als Live-Hintergrund", "Version": "0.1.0",
				"Authors": []map[string]string{{"Name": "Luca Steinke", "Email": "github@luca.steinke.pro"}},
				"License": "AGPL-3.0-or-later", "Icon": "preferences-desktop-wallpaper",
			},
			"X-Plasma-API-Minimum-Version": "6.0",
		}, "", "  ")
		if err := os.WriteFile(dir+"/metadata.json", meta, 0o644); err != nil {
			return err
		}
		ui := dir + "/contents/ui/main.qml"
		if err := os.MkdirAll(filepath.Dir(ui), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(ui, fmt.Appendf(nil, plasmaQML, s.scene), 0o644); err != nil {
			return err
		}
		fmt.Println(dir)
	}
	return nil
}

// site schreibt alle Szenen als statische Seite nach _site (für die Live-Vorschau).
func site() error {
	if err := os.RemoveAll("_site"); err != nil {
		return err
	}
	for _, s := range savers {
		if err := copyScene(s.scene, "_site"); err != nil {
			return err
		}
	}
	fmt.Println("_site  (Szene über die Adresse wählen: #scene=pipes|maze|aquarium|aviary)")
	return nil
}

// ---------------------------------------------------------------- credits

// credits schreibt CREDITS.md aus dem, was die Szenen laden, und aus photos.tsv.
func credits() error {
	texSet, envSet, modelSet := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, s := range savers {
		tex, env, _, models, err := sceneNeeds(s.scene)
		if err != nil {
			return err
		}
		for _, v := range tex {
			texSet[v] = true
		}
		for _, v := range env {
			envSet[v] = true
		}
		for _, v := range models {
			modelSet[v] = true
		}
	}
	var b strings.Builder
	b.WriteString("# Quellen und Lizenzen der Assets\n\nErzeugt mit `task credits` aus den Szenen (`web/*.js`) und `photos.tsv`. Nicht von Hand ändern.\n\n")
	b.WriteString("## Programm\n\n- [three.js](https://threejs.org) r159, MIT, © three.js authors (https://www.npmjs.com/package/three/v/0.159.0)\n\n")
	for _, sec := range []struct {
		title string
		set   map[string]bool
	}{{"Texturen (2K, mit Normalen-, Rauheits- und Höhenkarten)", texSet}, {"Himmel und Umgebungen (HDRI)", envSet}, {"3D-Modelle (fotogescannt)", modelSet}} {
		ids := make([]string, 0, len(sec.set))
		for id := range sec.set {
			ids = append(ids, id)
		}
		sort.Strings(ids)
		fmt.Fprintf(&b, "## %s\n\nAlle von [Poly Haven](https://polyhaven.com), Lizenz [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).\n\n", sec.title)
		for _, id := range ids {
			fmt.Fprintf(&b, "- [%s](https://polyhaven.com/a/%s)\n", id, id)
		}
		b.WriteString("\n")
	}
	b.WriteString("## Tierfotos\n\nVon [Wikimedia Commons](https://commons.wikimedia.org), freigestellt (Hintergrund entfernt) und als Sprites verwendet. Die bearbeiteten Fotos in `photos/` stehen unter derselben Lizenz wie das Original.\n\n| Datei | Original | Urheber | Lizenz |\n|---|---|---|---|\n")
	f, err := os.Open("photos.tsv")
	if err != nil {
		return err
	}
	defer f.Close()
	for sc := bufio.NewScanner(f); sc.Scan(); {
		col := strings.Split(sc.Text(), "\t")
		if strings.HasPrefix(col[0], "#") || len(col) < 4 {
			continue
		}
		fmt.Fprintf(&b, "| `photos/%s.png` | [%s](https://commons.wikimedia.org/wiki/File:%s) | %s | %s |\n", col[0], col[1], url.PathEscape(strings.ReplaceAll(col[1], " ", "_")), col[2], col[3])
	}
	b.WriteString("\n## Selbst erzeugt\n\nBlätter, Efeu, Flecken, Spinnweben, Einschüsse, Fenster, Wasserwellen, Flammen und Lichtstrahlen zeichnet der Code zur Laufzeit (Canvas, Shader). Kein fremdes Material.\n")
	return os.WriteFile("CREDITS.md", []byte(b.String()), 0o644)
}

func copyFile(from, to string) error {
	data, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	return os.WriteFile(to, data, 0o644)
}

// ---------------------------------------------------------------- serve

// serve liefert web/ und assets/ aus; über file:// lädt der Browser keine Texturen in WebGL.
func serve() error {
	http.Handle("/assets/photo/", http.StripPrefix("/assets/photo/", http.FileServer(http.Dir("photos"))))
	http.Handle("/assets/", http.StripPrefix("/assets/", http.FileServer(http.Dir("assets"))))
	http.Handle("/three.min.js", http.FileServer(http.Dir("assets")))
	http.Handle("/", http.FileServer(http.Dir("web")))
	fmt.Println("http://" + addr + "/#scene=pipes   (maze, aquarium, aviary; &config=1 zeigt die Optionen). Ende: Strg+C")
	return http.ListenAndServe(addr, nil)
}
