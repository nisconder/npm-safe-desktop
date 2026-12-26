package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
)

func TestVersion(t *testing.T) {
	for _, c := range []struct{ id, tag, want string }{
		{"org.npmsafe.desktop", "2.10.0", "2.10.0"},
		{"org.npmsafe.desktop", "2.0.4", ""},
		{"org.npmsafe.desktop", "2.0.3", ""},
		{"org.npmsafe.desktop", "3.0.0-rc", ""},
		{"wrong", "3.1.0", ""},
		{"org.npmsafe.desktop", "9.3.0" + strings.Repeat(" ", 16384), ""},
	} {
		data := fmt.Sprintf(`{"applicationId":%q,"version":%q,"downloadURL":"file:///ignored"}`, c.id, c.tag)
		if got := available(strings.NewReader(data), "2.0.4"); got != c.want {
			t.Errorf("%s: %q", c.id, got)
		}
	}
	if available(strings.NewReader("invalid"), "2.0.4") != "" {
		t.Fatal("invalid manifest accepted")
	}
}

func TestEmbeddedScripts(t *testing.T) {
	index, err := assets.ReadFile("resources/index.html")
	if err != nil {
		t.Fatal(err)
	}
	scripts := regexp.MustCompile(`<script src="(js/[^"]+)"></script>`).FindAllSubmatch(index, -1)
	if len(scripts) == 0 || string(scripts[len(scripts)-1][1]) != "js/main.js" {
		t.Fatal("workflow scripts must load before startup")
	}
	for _, script := range scripts {
		path := "resources/" + string(script[1])
		if data, err := assets.ReadFile(path); err != nil || len(data) == 0 {
			t.Fatalf("missing embedded script %s: %v", path, err)
		}
	}
}

func TestLocalEngine(t *testing.T) {
	home := t.TempDir()
	for _, key := range []string{"HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"} {
		t.Setenv(key, home)
	}
	for _, key := range []string{"OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "NODE_OPTIONS", "NODE_PATH"} {
		t.Setenv(key, "")
	}
	db := filepath.Join(home, ".npm-safe")
	if err := os.Mkdir(db, 0700); err != nil {
		t.Fatal(err)
	}
	legacy := filepath.Join(db, "history.json")
	if err := os.WriteFile(legacy, []byte(`[{"packageName":"local-example","level":"safe","score":98}]`), 0600); err != nil {
		t.Fatal(err)
	}
	engine := Engine{ready: make(chan struct{})}
	cmd := exec.Command("node", "resources/extensions/core/engine.mjs", "--pipe")
	cmd.Stderr = os.Stderr
	if err := engine.connect(cmd); err != nil {
		t.Fatal(err)
	}
	close(engine.ready)
	t.Cleanup(func() {
		if cmd.ProcessState == nil {
			engine.stop(context.Background())
		}
	})
	invoke := func(method string, data map[string]any) any {
		t.Helper()
		value, err := engine.Call(method, data)
		if err != nil {
			t.Fatalf("%s: %v", method, err)
		}
		return value
	}
	req := map[string]any{}
	for _, name := range []string{"__proto__", "constructor", "getLlmConfig", "arbitrary"} {
		if _, err := engine.Call(name, req); err == nil {
			t.Errorf("unexpected method accepted: %s", name)
		}
	}
	if v := invoke("getSetting", map[string]any{"key": "unset"}); v != nil {
		t.Fatal("missing setting", v)
	}
	if v := invoke("getLlmStatus", req).(map[string]any); v["enabled"] != false || v["apiKey"] != nil {
		t.Fatal("profile isolation")
	}
	if v := invoke("listRules", req).([]any); len(v) < 12 {
		t.Fatal("rules missing")
	}
	var group sync.WaitGroup
	for i := 0; i < 24; i++ {
		group.Add(1)
		go func() {
			defer group.Done()
			setting := map[string]any{"key": fmt.Sprint(i), "value": fmt.Sprintf("中文\n%d", i)}
			if _, err := engine.Call("setSetting", setting); err != nil {
				t.Error(err)
			}
			if got, err := engine.Call("getSetting", setting); err != nil || got != setting["value"] {
				t.Errorf("reply %d: %v %v", i, got, err)
			}
			if i%3 == 0 {
				v, err := engine.Call("getHistory", req)
				if err != nil || len(v.([]any)) != 1 {
					t.Error("history migration", err)
				}
			}
		}()
	}
	group.Wait()
	if _, err := os.Stat(legacy); !os.IsNotExist(err) {
		t.Fatal("legacy history not migrated")
	}
	pin := "github:sample/orbit#" + strings.Repeat("a", 40)
	invoke("addHistory", map[string]any{
		"packageName": "orbit-demo", "level": "safe", "score": 95, "timestamp": "2099-01-01T00:00:00Z",
		"origin": map[string]any{"sourceKind": "github", "pinnedSpec": pin, "targetKind": "npm"},
	})
	row := invoke("getHistory", req).([]any)[0].(map[string]any)
	if row["packageName"] != "orbit-demo" || row["version"] != nil || row["origin"].(map[string]any)["pinnedSpec"] != pin {
		t.Fatalf("history lost the original source: %v", row)
	}
	if v := invoke("refreshWatched", map[string]any{"name": "not-watched", "operationId": "test-unwatched"}); v != "removed" {
		t.Fatal("unwatched package was not skipped")
	}
	if v := invoke("cancelOperation", map[string]any{"operationId": "not-running"}); v != false {
		t.Fatal("unexpected cancellation")
	}
	for _, name := range []string{"resolveComparison", "compareReleases", "comparisonReport"} {
		if _, err := engine.Call(name, map[string]any{"name": "github:o/r", "operationId": "test-invalid"}); err == nil ||
			strings.Contains(err.Error(), "Invalid engine request") {
			t.Errorf("%s should reject this input without a network call: %v", name, err)
		}
	}
	if v := invoke("clearHistory", req); v != nil {
		t.Fatal("void method must return null", v)
	}
	if len(invoke("getHistory", req).([]any)) != 0 {
		t.Fatal("history remains")
	}
	engine.stop(context.Background())
	if cmd.ProcessState == nil || !cmd.ProcessState.Success() {
		t.Fatal("unclean engine exit", cmd.ProcessState)
	}
	if _, err := engine.Call("getSetting", req); err == nil {
		t.Fatal("closed engine accepted request")
	}
}
