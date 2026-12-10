// Workplan Studio setup launcher.
//
// Unpacks the embedded application package to a temporary folder, adds the
// setup UI script and branding, and runs the WinForms setup UI with Windows
// PowerShell. Pass --remove to run the uninstaller UI.
//
// Build with build.ps1: it produces a normal (windowless) and a Diagnostic
// (console, verbose) installer from this one source.
package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

//go:embed payload.zip
var payload []byte

//go:embed Setup-Gui.ps1
var setupScript []byte

//go:embed assets/setup-logo.png
var setupLogo []byte

//go:embed assets/workplan-studio.ico
var setupIcon []byte

// Set to "true" with -ldflags "-X main.diagnostic=true" for the Diagnostic build.
var diagnostic = "false"

const (
	appTitle   = "Workplan Studio Setup"
	guiMarker  = "WORKPLAN_GUI_STARTING"
	scriptName = "Setup-Gui.ps1"

	createNoWindow = 0x08000000 // CREATE_NO_WINDOW
)

var (
	shell32       = syscall.NewLazyDLL("shell32.dll")
	user32        = syscall.NewLazyDLL("user32.dll")
	isUserAnAdmin = shell32.NewProc("IsUserAnAdmin")
	shellExecuteW = shell32.NewProc("ShellExecuteW")
	messageBoxW   = user32.NewProc("MessageBoxW")
)

func main() { os.Exit(run()) }

func run() int {
	diag := diagnostic == "true"
	remove := len(os.Args) > 1 && os.Args[1] == "--remove"

	exe, err := os.Executable()
	if err != nil {
		return fail("Could not locate the setup program.", err, "")
	}

	// The manifest asks for elevation; this covers launches that bypass it.
	if !isAdmin() {
		if diag {
			fmt.Println("Requesting administrator permission...")
		}
		if err := elevate(exe, os.Args[1:]); err != nil {
			return fail("Administrator permission is required to install Workplan Studio.", err, "")
		}
		return 0
	}

	logPath := ""
	var logFile *os.File
	if dir := os.Getenv("LOCALAPPDATA"); dir != "" {
		logDir := filepath.Join(dir, "WorkplanStudio", "SetupLogs")
		if os.MkdirAll(logDir, 0o755) == nil {
			if f, err := os.CreateTemp(logDir, "launcher-*.log"); err == nil {
				logFile, logPath = f, f.Name()
				defer logFile.Close()
			}
		}
	}
	logf := func(format string, a ...any) {
		line := fmt.Sprintf(format, a...)
		if logFile != nil {
			fmt.Fprintln(logFile, line)
		}
		if diag {
			fmt.Println(line)
		}
	}
	logf("Workplan Studio setup launcher (remove=%v, diagnostic=%v)", remove, diag)
	logf("Launcher: %s", exe)

	tmp, err := os.MkdirTemp("", "WorkplanStudio-Setup-")
	if err != nil {
		return fail("Could not create a temporary folder.", err, logPath)
	}
	defer os.RemoveAll(tmp)
	logf("Extracting package to %s", tmp)

	pkg, err := extract(payload, tmp)
	if err != nil {
		logf("ERROR: %v", err)
		return fail("The setup package could not be extracted.", err, logPath)
	}
	for name, data := range map[string][]byte{scriptName: setupScript, "setup-logo.png": setupLogo, "setup.ico": setupIcon} {
		if err := os.WriteFile(filepath.Join(pkg, name), data, 0o644); err != nil {
			logf("ERROR: %v", err)
			return fail("The setup files could not be written.", err, logPath)
		}
	}

	root := os.Getenv("SystemRoot")
	if root == "" {
		root = `C:\Windows`
	}
	ps := filepath.Join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	args := []string{"-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", filepath.Join(pkg, scriptName), "-Launcher", exe}
	if remove {
		args = append(args, "-Remove")
	}
	cmd := exec.Command(ps, args...)
	cmd.Dir = pkg
	// Normal build: give PowerShell no console at all. Do NOT use HideWindow:
	// Windows applies SW_HIDE to the first window the child shows, which is
	// the setup form itself, so setup would run invisibly.
	if !diag {
		cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
	}

	out, err := cmd.StdoutPipe()
	if err != nil {
		return fail("Could not start Windows PowerShell.", err, logPath)
	}
	cmd.Stderr = cmd.Stdout
	logf("Starting %s %s", ps, strings.Join(args, " "))
	if err := cmd.Start(); err != nil {
		logf("ERROR: %v", err)
		return fail("Could not start Windows PowerShell.", err, logPath)
	}
	started := false
	sc := bufio.NewScanner(out)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		line := sc.Text()
		if strings.TrimSpace(line) == guiMarker {
			started = true
		}
		logf("%s", line)
	}
	err = cmd.Wait()
	switch {
	case err != nil && !started:
		logf("ERROR: %v", err)
		return fail("The setup window could not be started.", err, logPath)
	case err != nil:
		logf("Setup UI exited with: %v", err)
		return 1
	case !started:
		return fail("The setup window did not start.", errors.New("PowerShell exited before the setup window opened"), logPath)
	}
	logf("Setup UI closed.")
	return 0
}

// extract unpacks the zip into dest and returns the package folder (the one
// that holds Install-WorkplanStudio.ps1).
func extract(data []byte, dest string) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	base := filepath.Clean(dest) + string(os.PathSeparator)
	pkg := ""
	for _, f := range zr.File {
		target := filepath.Join(dest, filepath.FromSlash(f.Name))
		if !strings.HasPrefix(target+string(os.PathSeparator), base) {
			return "", fmt.Errorf("unsafe path in package: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return "", err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return "", err
		}
		if err := writeEntry(f, target); err != nil {
			return "", err
		}
		if filepath.Base(target) == "Install-WorkplanStudio.ps1" {
			pkg = filepath.Dir(target)
		}
	}
	if pkg == "" {
		return "", errors.New("Install-WorkplanStudio.ps1 is missing from the package")
	}
	return pkg, nil
}

func writeEntry(f *zip.File, target string) error {
	rc, err := f.Open()
	if err != nil {
		return err
	}
	defer rc.Close()
	w, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(w, rc); err != nil {
		w.Close()
		return err
	}
	return w.Close()
}

func isAdmin() bool {
	r, _, _ := isUserAnAdmin.Call()
	return r != 0
}

func elevate(exe string, args []string) error {
	quoted := make([]string, len(args))
	for i, a := range args {
		quoted[i] = syscall.EscapeArg(a)
	}
	verb, _ := syscall.UTF16PtrFromString("runas")
	file, _ := syscall.UTF16PtrFromString(exe)
	params, _ := syscall.UTF16PtrFromString(strings.Join(quoted, " "))
	r, _, _ := shellExecuteW.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(file)), uintptr(unsafe.Pointer(params)), 0, 1)
	if r <= 32 {
		return fmt.Errorf("ShellExecute failed (code %d)", r)
	}
	return nil
}

func fail(msg string, err error, logPath string) int {
	text := msg
	if err != nil {
		text += "\n\n" + err.Error()
	}
	if logPath != "" {
		text += "\n\nStartup log: " + logPath
	}
	if diagnostic == "true" {
		fmt.Fprintln(os.Stderr, "ERROR: "+text)
	}
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString(appTitle)
	messageBoxW.Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x10) // MB_ICONERROR
	return 1
}
