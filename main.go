// npm-safe desktop. Only the local UI is served to the webview.
package main

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"net/http"
	"os"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed resources/index.html resources/styles.css resources/js/main.js resources/icons/appIcon.svg
//go:embed resources/js/workflow.js resources/js/records.js resources/js/watch.js
//go:embed resources/js/comparison.js resources/js/ci-report.js resources/js/risk-actions.js
var assets embed.FS

//go:embed resources/icons/appIcon.png
var appIcon []byte

func main() {
	ui, err := fs.Sub(assets, "resources")
	if err != nil {
		panic(err)
	}
	engine := &Engine{ready: make(chan struct{})}
	err = wails.Run(&options.App{
		Title: "npm-safe", Width: 1100, Height: 750, MinWidth: 800, MinHeight: 550,
		BackgroundColour: options.NewRGB(21, 30, 42),
		AssetServer:      &assetserver.Options{Assets: ui, Middleware: localContent},
		OnDomReady:       func(ctx context.Context) { go checkUpdates(ctx) },
		OnStartup:        engine.start, OnShutdown: engine.stop, Bind: []any{engine},
		Linux: &linux.Options{
			Icon: appIcon, WebviewGpuPolicy: linux.WebviewGpuPolicyNever,
		},
		Windows: &windows.Options{
			WindowClassName: "org.npmsafe.desktop", DLLSearchPaths: windows.DLLSearchSystem32,
		},
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func localContent(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'")
		next.ServeHTTP(w, r)
	})
}
