package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var releases = "https://github.com/nisconder/npm-safe-desktop/releases/latest"

var version string // injected by the release builder, empty for local runs

func stable(tag string) []int {
	if !regexp.MustCompile(`^[0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}$`).MatchString(tag) {
		return nil
	}
	var parts []int
	for _, p := range strings.Split(tag, ".") {
		n, _ := strconv.Atoi(p)
		parts = append(parts, n)
	}
	return parts
}

// Parse the version only. No URL or command supplied by a remote response is trusted.
func available(r io.Reader, current string) string {
	var manifest struct{ ApplicationID, Version string }
	data, err := io.ReadAll(io.LimitReader(r, 16385))
	if err != nil || len(data) > 16384 || json.Unmarshal(data, &manifest) != nil ||
		manifest.ApplicationID != "org.npmsafe.desktop" {
		return ""
	}
	if local := stable(current); local != nil && slices.Compare(stable(manifest.Version), local) > 0 {
		return manifest.Version
	}
	return ""
}

func checkUpdates(ctx context.Context) {
	if version == "" || os.Getenv("NPM_SAFE_NO_UPDATE_CHECK") == "1" {
		return
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, releases+"/download/update_manifest_v2.json", nil)
	if err != nil {
		return
	}
	res, err := (&http.Client{Timeout: 8 * time.Second}).Do(req)
	if err != nil {
		return
	}
	defer res.Body.Close()
	latest := available(res.Body, version)
	if res.StatusCode != http.StatusOK || latest == "" || ctx.Err() != nil {
		return
	}
	answer, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{
		Type: runtime.QuestionDialog, Title: "npm-safe 更新", DefaultButton: "No", CancelButton: "No",
		Buttons: []string{"Yes", "No"}, Message: "发现新版本 " + latest + "。是否打开下载页获取完整应用？",
	})
	if err == nil && answer == "Yes" {
		runtime.BrowserOpenURL(ctx, releases)
	}
}
