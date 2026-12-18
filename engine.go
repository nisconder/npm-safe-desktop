package main

import (
	"context"
	"errors"
	"io"
	"net/rpc"
	"net/rpc/jsonrpc"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// Single child per window. JSON-RPC multiplexes requests including concurrent
// settings reads while a source review is running. No listening port is needed.
type Engine struct {
	ready  chan struct{}
	client *rpc.Client
	child  *exec.Cmd
}
type pipes struct {
	io.Reader
	io.WriteCloser
}

var configureChild = func(*exec.Cmd) {}

func (e *Engine) start(context.Context) {
	defer close(e.ready)
	exe, err := os.Executable()
	if err != nil {
		return
	}
	dir := filepath.Join(filepath.Dir(exe), "runtime")
	binary := "node"
	if runtime.GOOS == "windows" {
		binary += ".exe"
	}
	cmd := exec.Command(filepath.Join(dir, binary), filepath.Join(dir, "engine.mjs"), "--pipe")
	cmd.Dir = dir
	cmd.Env = []string{}
	for _, pair := range os.Environ() {
		key, _, _ := strings.Cut(pair, "=")
		if !strings.EqualFold(key, "NODE_OPTIONS") && !strings.EqualFold(key, "NODE_PATH") {
			cmd.Env = append(cmd.Env, pair)
		}
	}
	configureChild(cmd)
	e.connect(cmd)
}

func (e *Engine) connect(cmd *exec.Cmd) error {
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return err
	}
	if err := cmd.Start(); err != nil {
		in.Close()
		out.Close()
		return err
	}
	e.child = cmd
	e.client = jsonrpc.NewClient(pipes{out, in})
	return nil
}

// Call is the only binding. The engine independently checks its method allowlist.
func (e *Engine) Call(method string, data map[string]any) (any, error) {
	<-e.ready
	if e.client == nil {
		return nil, errors.New("无法启动扫描引擎，请完整解压应用和 runtime 目录。")
	}
	var reply struct{ Value any }
	err := e.client.Call(method, data, &reply)
	return reply.Value, err
}

func (e *Engine) stop(context.Context) {
	<-e.ready
	if e.client == nil {
		return
	}
	// Closing stdin normally lets Node close SQLite. Bound shutdown if a task is stuck.
	timer := time.AfterFunc(3*time.Second, func() { _ = e.child.Process.Kill() })
	defer timer.Stop()
	e.client.Close()
	e.child.Wait()
}
