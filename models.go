package main

// Fotogescannte 3D-Modelle von Poly Haven (CC0): glTF laden und für die Szenen umwandeln.
// Ergebnis je Modell: assets/models/<id>/model.js (Geometrie als Base64, füllt MODELS[id]) und die Texturen.
// Als Skript statt Binärdatei, weil der Bildschirmschoner über file:// läuft und dort nur <script> sicher lädt.

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
)

type texRef struct{ Index int }

type gltfDoc struct {
	Scene  int
	Scenes []struct{ Nodes []int }
	Nodes  []struct {
		Mesh        *int
		Children    []int
		Matrix      []float64
		Translation []float64
		Rotation    []float64
		Scale       []float64
	}
	Meshes []struct {
		Primitives []struct {
			Attributes map[string]int
			Indices    *int
			Material   *int
		}
	}
	Materials []struct {
		PBR struct {
			BaseColorTexture         *texRef
			MetallicRoughnessTexture *texRef
		} `json:"pbrMetallicRoughness"`
		NormalTexture *texRef
		AlphaMode     string
		DoubleSided   bool
	}
	Textures  []struct{ Source int }
	Images    []struct{ URI string }
	Accessors []struct {
		BufferView    int
		ByteOffset    int
		ComponentType int
		Count         int
		Type          string
	}
	BufferViews []struct{ Buffer, ByteOffset, ByteStride int }
	Buffers     []struct{ URI string }
}

// part ist ein Teil eines Modells mit einem Material.
type part struct {
	Pos    string  `json:"pos"`
	Nor    string  `json:"nor"`
	UV     string  `json:"uv"`
	Idx    string  `json:"idx"`
	Map    string  `json:"map,omitempty"`
	Normal string  `json:"normalMap,omitempty"`
	ARM    string  `json:"arm,omitempty"`
	Alpha  float64 `json:"alpha,omitempty"` // > 0: Blätter und Ähnliches, Kante bei diesem Alphawert
	Double bool    `json:"double,omitempty"`
}

type mat4 [16]float64 // spaltenweise wie in glTF

func (a mat4) mul(b mat4) (c mat4) {
	for col := 0; col < 4; col++ {
		for row := 0; row < 4; row++ {
			for k := 0; k < 4; k++ {
				c[col*4+row] += a[k*4+row] * b[col*4+k]
			}
		}
	}
	return
}

func nodeMatrix(m, t, r, s []float64) mat4 {
	if len(m) == 16 {
		return mat4(m)
	}
	tx, sc, q := []float64{0, 0, 0}, []float64{1, 1, 1}, []float64{0, 0, 0, 1}
	if len(t) == 3 {
		tx = t
	}
	if len(s) == 3 {
		sc = s
	}
	if len(r) == 4 {
		q = r
	}
	x, y, z, w := q[0], q[1], q[2], q[3]
	return mat4{
		(1 - 2*(y*y+z*z)) * sc[0], 2 * (x*y + z*w) * sc[0], 2 * (x*z - y*w) * sc[0], 0,
		2 * (x*y - z*w) * sc[1], (1 - 2*(x*x+z*z)) * sc[1], 2 * (y*z + x*w) * sc[1], 0,
		2 * (x*z + y*w) * sc[2], 2 * (y*z - x*w) * sc[2], (1 - 2*(x*x+y*y)) * sc[2], 0,
		tx[0], tx[1], tx[2], 1,
	}
}

// convertModel liest dir/<id>.gltf und schreibt out/model.js; gibt die benutzten Texturdateien zurück.
func convertModel(id, dir, out string) ([]string, error) {
	raw, err := os.ReadFile(filepath.Join(dir, id+".gltf"))
	if err != nil {
		return nil, err
	}
	var g gltfDoc
	if err := json.Unmarshal(raw, &g); err != nil {
		return nil, fmt.Errorf("%s.gltf: %w", id, err)
	}
	bufs := make([][]byte, len(g.Buffers))
	for i, b := range g.Buffers {
		if bufs[i], err = os.ReadFile(filepath.Join(dir, b.URI)); err != nil {
			return nil, err
		}
	}
	// read liefert die Zahlen eines Accessors als float64 (Indizes ebenso)
	read := func(ai int) ([]float64, error) {
		a := g.Accessors[ai]
		comps := map[string]int{"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a.Type]
		size := map[int]int{5121: 1, 5123: 2, 5125: 4, 5126: 4}[a.ComponentType]
		if comps == 0 || size == 0 {
			return nil, fmt.Errorf("%s: Accessor %d mit Typ %s/%d nicht unterstützt", id, ai, a.Type, a.ComponentType)
		}
		v := g.BufferViews[a.BufferView]
		stride := v.ByteStride
		if stride == 0 {
			stride = comps * size
		}
		data, res := bufs[v.Buffer][v.ByteOffset+a.ByteOffset:], make([]float64, 0, a.Count*comps)
		for i := 0; i < a.Count; i++ {
			for c := 0; c < comps; c++ {
				b := data[i*stride+c*size:]
				switch a.ComponentType {
				case 5121:
					res = append(res, float64(b[0]))
				case 5123:
					res = append(res, float64(binary.LittleEndian.Uint16(b)))
				case 5125:
					res = append(res, float64(binary.LittleEndian.Uint32(b)))
				default:
					res = append(res, float64(math.Float32frombits(binary.LittleEndian.Uint32(b))))
				}
			}
		}
		return res, nil
	}
	f32 := func(v []float64) string {
		b := make([]byte, 4*len(v))
		for i, x := range v {
			binary.LittleEndian.PutUint32(b[4*i:], math.Float32bits(float32(x)))
		}
		return base64.StdEncoding.EncodeToString(b)
	}
	texFile := func(t *texRef) string {
		if t == nil {
			return ""
		}
		return filepath.Base(g.Images[g.Textures[t.Index].Source].URI)
	}

	var parts []part
	var files []string
	lo, hi := [3]float64{math.Inf(1), math.Inf(1), math.Inf(1)}, [3]float64{math.Inf(-1), math.Inf(-1), math.Inf(-1)}
	var walk func(ni int, parent mat4) error
	walk = func(ni int, parent mat4) error {
		n := g.Nodes[ni]
		m := parent.mul(nodeMatrix(n.Matrix, n.Translation, n.Rotation, n.Scale))
		if n.Mesh != nil {
			for _, p := range g.Meshes[*n.Mesh].Primitives {
				pi, ok := p.Attributes["POSITION"]
				if !ok || p.Indices == nil {
					continue
				}
				pos, err := read(pi)
				if err != nil {
					return err
				}
				idxF, err := read(*p.Indices)
				if err != nil {
					return err
				}
				var nor, uv []float64
				if ai, ok := p.Attributes["NORMAL"]; ok {
					if nor, err = read(ai); err != nil {
						return err
					}
				}
				if ai, ok := p.Attributes["TEXCOORD_0"]; ok {
					if uv, err = read(ai); err != nil {
						return err
					}
				}
				for i := 0; i+2 < len(pos); i += 3 { // Lage des Knotens einrechnen
					x, y, z := pos[i], pos[i+1], pos[i+2]
					w := [3]float64{m[0]*x + m[4]*y + m[8]*z + m[12], m[1]*x + m[5]*y + m[9]*z + m[13], m[2]*x + m[6]*y + m[10]*z + m[14]}
					for k := 0; k < 3; k++ {
						pos[i+k] = w[k]
						lo[k], hi[k] = math.Min(lo[k], w[k]), math.Max(hi[k], w[k])
					}
					if i+2 < len(nor) {
						nx, ny, nz := nor[i], nor[i+1], nor[i+2]
						v := [3]float64{m[0]*nx + m[4]*ny + m[8]*nz, m[1]*nx + m[5]*ny + m[9]*nz, m[2]*nx + m[6]*ny + m[10]*nz}
						l := math.Sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]) + 1e-12
						nor[i], nor[i+1], nor[i+2] = v[0]/l, v[1]/l, v[2]/l
					}
				}
				for i := 1; i < len(uv); i += 2 { // three.js lädt Bilder mit dem Ursprung unten
					uv[i] = 1 - uv[i]
				}
				ib := make([]byte, 4*len(idxF))
				for i, x := range idxF {
					binary.LittleEndian.PutUint32(ib[4*i:], uint32(x))
				}
				pt := part{Pos: f32(pos), Nor: f32(nor), UV: f32(uv), Idx: base64.StdEncoding.EncodeToString(ib)}
				if p.Material != nil {
					mt := g.Materials[*p.Material]
					pt.Map, pt.Normal, pt.ARM = texFile(mt.PBR.BaseColorTexture), texFile(mt.NormalTexture), texFile(mt.PBR.MetallicRoughnessTexture)
					pt.Double = mt.DoubleSided
					if mt.AlphaMode == "MASK" || mt.AlphaMode == "BLEND" {
						pt.Alpha = 0.5
					}
					for _, f := range []string{pt.Map, pt.Normal, pt.ARM} {
						if f != "" {
							files = append(files, f)
						}
					}
				}
				parts = append(parts, pt)
			}
		}
		for _, c := range n.Children {
			if err := walk(c, m); err != nil {
				return err
			}
		}
		return nil
	}
	if len(g.Scenes) == 0 {
		return nil, fmt.Errorf("%s: keine Szene", id)
	}
	ident := mat4{1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1}
	for _, ni := range g.Scenes[g.Scene].Nodes {
		if err := walk(ni, ident); err != nil {
			return nil, err
		}
	}
	if len(parts) == 0 {
		return nil, fmt.Errorf("%s: keine Geometrie", id)
	}
	js, err := json.Marshal(map[string]any{"parts": parts, "min": lo, "max": hi})
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return nil, err
	}
	return files, os.WriteFile(filepath.Join(out, "model.js"), fmt.Appendf(nil, "MODELS[%q]=%s;\n", id, js), 0o644)
}

// modelAsset lädt ein Modell (glTF mit 1K-Texturen) und wandelt es um.
func modelAsset(id string) error {
	out, raw := "assets/models/"+id, "assets/raw/models/"+id
	if exists(out + "/model.js") {
		return nil
	}
	if !exists(raw + "/" + id + ".gltf") {
		var files struct {
			GLTF map[string]map[string]struct {
				URL     string
				Include map[string]struct{ URL string }
			}
		}
		if err := getJSON("https://api.polyhaven.com/files/"+id, &files); err != nil {
			return err
		}
		g := files.GLTF["1k"]["gltf"]
		if g.URL == "" {
			return fmt.Errorf("Poly Haven: %s hat kein glTF", id)
		}
		if err := os.MkdirAll(raw, 0o755); err != nil {
			return err
		}
		for rel, f := range g.Include { // .bin und Texturen; alles flach ablegen
			if err := get(f.URL, filepath.Join(raw, filepath.Base(rel))); err != nil {
				return err
			}
		}
		if err := get(g.URL, raw+"/"+id+".gltf"); err != nil {
			return err
		}
	}
	files, err := convertModel(id, raw, out)
	if err != nil {
		return err
	}
	for _, f := range files {
		if err := copyFile(filepath.Join(raw, f), filepath.Join(out, f)); err != nil {
			return err
		}
	}
	fmt.Println("Modell:", out)
	return nil
}
