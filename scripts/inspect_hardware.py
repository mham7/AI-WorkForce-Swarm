#!/usr/bin/env python3
"""Phase 0: inspect THIS machine (run it on your home laptop). Read-only, stdlib only.
Writes phase0_report.json and prints a summary you can paste back to Claude."""
import json, os, platform, shutil, subprocess, sys, urllib.request

def sh(cmd, timeout=20):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.stdout.strip()
    except Exception:
        return ""

def ps(expr):
    return sh(["powershell", "-NoProfile", "-Command", expr])

def ram_gb():
    s = platform.system()
    try:
        if s == "Linux":
            for l in open("/proc/meminfo"):
                if l.startswith("MemTotal"): return round(int(l.split()[1]) / 1048576, 1)
        if s == "Darwin":
            return round(int(sh(["sysctl", "-n", "hw.memsize"])) / 2**30, 1)
        if s == "Windows":
            import ctypes
            class M(ctypes.Structure):
                _fields_ = [("l", ctypes.c_ulong), ("p", ctypes.c_ulong), ("tp", ctypes.c_ulonglong),
                            ("ap", ctypes.c_ulonglong), ("tv", ctypes.c_ulonglong), ("av", ctypes.c_ulonglong),
                            ("tx", ctypes.c_ulonglong), ("ax", ctypes.c_ulonglong), ("ae", ctypes.c_ulonglong)]
            m = M(); m.l = ctypes.sizeof(M); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
            return round(m.tp / 2**30, 1)
    except Exception:
        pass
    return None

def cpu_name():
    s = platform.system()
    if s == "Linux":
        for l in open("/proc/cpuinfo"):
            if l.startswith("model name"): return l.split(":", 1)[1].strip()
    if s == "Darwin": return sh(["sysctl", "-n", "machdep.cpu.brand_string"]) or platform.processor()
    if s == "Windows": return ps("(Get-CimInstance Win32_Processor).Name") or platform.processor()
    return platform.processor()

def gpus():
    out = []
    smi = sh(["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"])
    for l in smi.splitlines():
        n, t, f = [x.strip() for x in l.split(",")]
        out.append({"name": n, "vram_gb": round(int(t) / 1024, 1), "vram_free_gb": round(int(f) / 1024, 1), "kind": "nvidia"})
    if not out:
        if platform.system() == "Windows":
            for n in ps("(Get-CimInstance Win32_VideoController).Name").splitlines():
                out.append({"name": n.strip(), "vram_gb": None, "kind": "other"})
        elif platform.system() == "Darwin":
            out.append({"name": sh(["system_profiler", "SPDisplaysDataType"]).split("Chipset Model:")[-1].split("\n")[0].strip(),
                        "vram_gb": None, "kind": "apple-unified" if platform.machine() == "arm64" else "other"})
        else:
            for l in sh(["lspci"]).splitlines():
                if "VGA" in l or "3D" in l: out.append({"name": l.split(": ", 1)[-1], "vram_gb": None, "kind": "other"})
    return out

def storage_type():
    s = platform.system()
    if s == "Windows": return ps("(Get-PhysicalDisk | Select -First 1).MediaType") or "unknown"
    if s == "Linux":
        try: return "HDD" if open("/sys/block/sda/queue/rotational").read().strip() == "1" else "SSD/NVMe"
        except Exception: return "unknown"
    return "SSD (assumed)"

def virtualization():
    s, v = platform.system(), "unknown"
    if s == "Linux":
        v = "yes" if any(k in open("/proc/cpuinfo").read() for k in ("vmx", "svm")) else "no"
    elif s == "Windows":
        v = ps("(Get-CimInstance Win32_Processor).VirtualizationFirmwareEnabled") or "unknown"
    elif s == "Darwin":
        v = sh(["sysctl", "-n", "kern.hv_support"]) or "unknown"
    return v

def tool(name, arg="--version"):
    p = shutil.which(name)
    return {"found": bool(p), "version": sh([name, arg]).splitlines()[0] if p and sh([name, arg]) else None}

def online():
    try: urllib.request.urlopen("https://example.com", timeout=8); return True
    except Exception: return False

def ollama_up():
    try: urllib.request.urlopen("http://127.0.0.1:11434/api/tags", timeout=3); return True
    except Exception: return False

def recommend(ram, gpu_list):
    vram = max([g.get("vram_gb") or 0 for g in gpu_list if g["kind"] == "nvidia"] or [0])
    unified = any(g["kind"] == "apple-unified" for g in gpu_list)
    budget = vram if vram >= 6 else (ram or 0) * (0.65 if unified else 0.45)  # heuristic usable model memory
    if budget < 4:  tier = ("qwen2.5:1.5b", "qwen2.5:3b", None, "Very limited: routine classification/drafting only. Hosted free tiers would be needed for anything harder.")
    elif budget < 7: tier = ("qwen2.5:3b", "qwen2.5:3b", "qwen2.5-coder:3b", "Small models: fine for summaries/extraction/drafts; weak for coding and deep reasoning.")
    elif budget < 12: tier = ("qwen2.5:3b", "qwen2.5:7b", "qwen2.5-coder:7b", "Good for routine work; 7B coding helps but is not autonomous-grade.")
    elif budget < 20: tier = ("qwen2.5:7b", "qwen2.5:14b", "qwen2.5-coder:14b", "Solid local tier; 14B is the best quality/speed point.")
    else: tier = ("qwen2.5:14b", "qwen2.5:32b", "qwen2.5-coder:32b", "Strong local tier; run only one large model at a time.")
    return {"usable_model_memory_gb_estimate": round(budget, 1),
            "fast": tier[0], "main": tier[1], "code": tier[2], "note": tier[3]}

def main():
    ram, gp = ram_gb(), gpus()
    du = shutil.disk_usage(os.path.expanduser("~"))
    rep = {
        "os": f"{platform.system()} {platform.release()} ({platform.version()[:60]})", "arch": platform.machine(),
        "cpu": cpu_name(), "cpu_threads": os.cpu_count(), "ram_gb": ram, "gpus": gp,
        "disk_free_gb": round(du.free / 2**30, 1), "disk_total_gb": round(du.total / 2**30, 1), "storage_type": storage_type(),
        "virtualization_enabled": virtualization(),
        "tools": {t: tool(t) for t in ("python3" if platform.system() != "Windows" else "python", "git", "node", "docker", "ollama")},
        "ollama_running": ollama_up(), "internet": online(),
        "battery_note": "Keep the laptop plugged in and set sleep to 'never' while plugged in, or tasks will pause.",
    }
    rep["model_recommendation"] = recommend(ram, gp)
    json.dump(rep, open("phase0_report.json", "w"), indent=2)
    print(json.dumps(rep, indent=2))
    print("\nSaved phase0_report.json - paste the output above back to Claude. Nothing was installed or changed.")

if __name__ == "__main__":
    main()
