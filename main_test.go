package main

import (
	"image"
	"image/color"
	"os"
	"reflect"
	"testing"
)

func TestNeeds(t *testing.T) {
	js := `
  const catalog = {
    spatz:       { name: 'Spatz', h: 0.32 },
    gruenspecht: { name: 'Grünspecht', clings: true },
  };
  bark = pbr('pine_bark', 1, 3); thin = pbr('pine_bark', 6, 0.4); g = pbr('forest_leaves_02', 10);
  envMap('env/garden_nook.jpg', f);
  const KIT = { rock: { model: 'rock_09', size: 1 }, fern: { model: 'fern_02' } };`
	tex, env, photos, models := needs(js)
	for _, c := range []struct{ got, want []string }{
		{tex, []string{"pine_bark", "forest_leaves_02"}},
		{env, []string{"garden_nook"}},
		{photos, []string{"spatz", "gruenspecht"}},
		{models, []string{"rock_09", "fern_02"}},
	} {
		if !reflect.DeepEqual(c.got, c.want) {
			t.Errorf("got %v, want %v", c.got, c.want)
		}
	}
}

// Jede Szene muss lesbar sein; die Tierszenen brauchen Fotos.
func TestScenes(t *testing.T) {
	for _, s := range savers {
		_, _, photos, _, err := sceneNeeds(s.scene)
		if err != nil {
			t.Fatal(err)
		}
		if animals := s.scene == "aquarium" || s.scene == "aviary"; animals != (len(photos) > 0) {
			t.Errorf("%s: Fotos %v", s.scene, photos)
		}
	}
	if _, err := os.Stat("photos.tsv"); err != nil {
		t.Error(err)
	}
}

func TestHalve(t *testing.T) {
	src := image.NewRGBA(image.Rect(0, 0, 4, 2))
	for x := 0; x < 4; x++ {
		src.Set(x, 0, color.RGBA{uint8(x * 40), 0, 0, 255})
		src.Set(x, 1, color.RGBA{uint8(x * 40), 100, 0, 255})
	}
	out := halve(src)
	if out.Bounds().Dx() != 2 || out.Bounds().Dy() != 1 {
		t.Fatal(out.Bounds())
	}
	if got := out.RGBAAt(1, 0); got != (color.RGBA{100, 50, 0, 255}) {
		t.Errorf("got %v", got)
	}
}
