"use strict";
const $ = id => document.getElementById(id);

async function lab() {
  const response = await fetch("./maskstride.wasm");
  if (!response.ok) throw Error("Kernel unavailable");
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const e = instance.exports;
  e.__wasm_call_ctors();
  const W = 160, H = 90, N = W * H;
  const a = e.blood_alloc(N, 16), b = e.blood_alloc(N, 16), out = e.blood_alloc(8, 16);
  if (!a || !b || !out) throw Error("No memory");
  const x = new Uint8Array(e.memory.buffer, a, N);
  const y = new Uint8Array(e.memory.buffer, b, N);
  const score = new Float64Array(e.memory.buffer, out, 1);
  const canvas = $("scene"), ctx = canvas.getContext("2d");
  canvas.width = 480;
  canvas.height = 270;
  const slider = $("offset");
  const points = [];
  // This contour generates example input pixels only. Blood computes both scores.
  for (let j = -35; j <= 35; ++j) for (let i = -35; i <= 35; ++i) {
    const theta = Math.atan2(j, i);
    if (Math.hypot(i, j) < 28 + 3*Math.sin(theta*3) + 2*Math.cos(theta*5) + 1.5*Math.sin(theta*7))
      points.push([i, j]);
  }
  function render() {
    const offset = Number(slider.value);
    const left = 80 - Math.floor(offset / 2);
    x.fill(0); y.fill(0);
    for (const [i, j] of points) {
      x[(45+j)*W+left+i] = 1;
      y[(45+j)*W+left+i+offset] = 1;
    }
    ctx.fillStyle = "#101116"; ctx.fillRect(0, 0, 480, 270);
    ctx.fillStyle = "#393943";
    for (let i=0;i<480;i+=12) for (let j=3;j<270;j+=12) ctx.fillRect(i,j,1,1);
    for (let k=0;k<N;++k) {
      if (!x[k] && !y[k]) continue;
      ctx.fillStyle = x[k] ? (y[k] ? "#fff4d7" : "#ff604e") : "#43cfbd";
      ctx.fillRect((k%W)*3, Math.floor(k/W)*3, 3, 3);
    }
    for (const [index, id] of ["iou","dice"].entries()) {
      if (e.ms_single(a, N, b, N, index, out, 1) !== 1) throw Error("Scoring failed");
      $(id).textContent = score[0].toFixed(3);
    }
    $("distance").textContent = offset + " px";
  }
  render(); slider.oninput = render; slider.disabled = false;
  $("engine").textContent = "● Blood / WebAssembly";
}

async function compare() {
  const results = await (await fetch("./scores.json")).json();
  const extra = await fetch("./image-comparison.json").then(r=>r.json()).catch(()=>({}));
  const draw = () => {
    const name = $("workload").value;
    const image = results.some(r => r.case === name && r.mode === "image");
    $("modeLabel").hidden = image;
    $("mode").disabled = image;
    const root = "https://github.com/Bloodstride-Labs/maskstride/blob/v0.3.0/";
    $("methodLink").href = root + (image ? "docs/vision.md#measurements" : "BENCHMARKS.md");
    $("dataLink").href = root + (image ? "vision-results.json" : "results.json");
    $("rounds").textContent = (image ? 100 : 30) + " samples per method";
    const entry = results.find(r => r.case === name && r.mode === (image ? "image" : $("mode").value));
    const idx = Number($("stat").value);
    const times = Object.entries(entry.stats).map(([name, v]) => [name, v[idx]]).sort((a,b) => a[1]-b[1]);
    $("chart").replaceChildren();
    $("caption").textContent = (image ? entry.images + (name === "segment" ? " photos" : " masks") : entry.pairs.toLocaleString("en-US") + " pair" + (entry.pairs === 1 ? "" : "s"))
      + " · " + ["Median", "95th percentile"][idx] + " latency · Lower is better";
    const drawRows = (target, series) => {
      for (const [name, time] of series) {
      const row = document.createElement("div");
      row.className = name === "Maskstride" ? "row ours" : "row";
      const label = document.createElement("span"), bar = document.createElement("div"), value = document.createElement("b");
      label.textContent = name;
      value.textContent = time < 1000 ? time.toFixed(2) + " µs" : (time / 1000).toFixed(3) + " ms";
      bar.style.width = (100*time/series.at(-1)[1]) + "%";
      row.append(label,bar,value); target.append(row);
      }
    };
    drawRows($("chart"), times);
    $("extraChart").replaceChildren();
    $("extraComparison").hidden = !extra[name];
    if (extra[name]) {
      const series = Object.entries(extra[name]).map(([key,v])=>[key,v[idx]]).sort((a,b)=>a[1]-b[1]);
      drawRows($("extraChart"),series);
    }
    $("competitorNote").textContent = image
      ? (name === "segment" ? "OpenCV is the full-pipeline reference. For comparable NumPy and Pillow timings, select Count and box or Binary threshold. The COCO libraries are measured on mask overlap." : "Release comparison against OpenCV. The separate study adds NumPy and Pillow.")
      : "Time ÷ Maskstride time · " + times.filter(([key])=>key!=="Maskstride").map(([key,v])=>key+" "+(v/entry.stats.Maskstride[idx]).toFixed(2)+"×").join(" · ")+". Below 1× favors the other workflow.";
    $("detail").textContent = {
      "segment":"Grayscale conversion, Otsu thresholding, 3 × 3 opening, labels, bounding boxes, areas and centroids. Decoding is excluded.",
      "measure":"Count foreground pixels and compute their bounding rectangle in eight masks derived from COCO8-Seg photos.",
      "threshold":"Apply a fixed binary cutoff to eight masks. OpenCV had the lower p95 despite a slightly higher median.",
      "COCO8-Seg":"Eight separate scenes at 640 × 640. Each labeled mask is compared with shifted copies of masks from its own scene. Predictions are synthetic.",
      "Single":"One 128 × 128 pair. Call overhead can dominate small inputs.",
      "Objects":"Two batches of 16 synthetic circles at 512 × 512.",
      "Crowded":"Two batches of 32 synthetic circles at 640 × 640.",
      "Noise":"Two batches of four 192 × 192 random masks. Noise is expensive for run-length encoding."
    }[entry.case];
  };
  for (const id of ["stat","workload","mode"]) $(id).onchange = draw;
  draw();
}

function copyExample(buttonId, exampleId) {
  const button = $(buttonId);
  const label = button.textContent;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText($(exampleId).textContent);
      button.textContent = "Copied";
      setTimeout(() => {button.textContent = label}, 1800);
    } catch { button.textContent = "Select text to copy"; }
  };
}
copyExample("copy", "sample");
copyExample("copyJs", "sampleJs");
lab().catch(() => {
  $("engine").textContent = "Unavailable";
  $("notice").textContent = "The demo needs a WebAssembly SIMD browser. See the source on GitHub.";
});
compare().catch(() => { $("caption").textContent = "Could not load results. See the raw data below."; });

const commands = {
  pip: ["python -m pip install maskstride==0.3.0", "CPython 3.11+ · x86-64-v3"],
  win: ["python -m pip install https://github.com/Bloodstride-Labs/maskstride/releases/download/v0.3.0/maskstride-0.3.0-cp311-abi3-win_amd64.whl", "CPython 3.11+ · Windows x86-64-v3"],
  linux: ["python -m pip install https://github.com/Bloodstride-Labs/maskstride/releases/download/v0.3.0/maskstride-0.3.0-cp311-abi3-linux_x86_64.whl", "CPython 3.11+ · Ubuntu x86-64-v3"],
  npm: ["npm install maskstride@0.3.0", "Node.js 18+ · WebAssembly SIMD"],
  git: ["git clone https://github.com/Bloodstride-Labs/maskstride.git", "Build with Blood 0.0.25"]
};
const tabs = document.querySelectorAll("[data-install]");
function showInstall(btn) {
  for (const other of tabs) other.setAttribute("aria-pressed", String(other===btn));
  const [line, note] = commands[btn.dataset.install];
  $("install").textContent = line;
  $("support").textContent = note;
  $("clip").textContent = "Copy";
}
for (const btn of tabs) btn.onclick=()=>showInstall(btn);
showInstall(tabs[0]);
$("clip").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("install").textContent);
    $("clip").textContent="Copied";
    setTimeout(()=>$("clip").textContent="Copy", 1700);
  } catch { $("clip").textContent="Select text"; }
};
