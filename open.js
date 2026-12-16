"use strict";
// Only read known, reviewed packages. Never execute scripts from arbitrary ZIPs.
const approved = new Set(["68472e3e8ad056265efe40baa13280ad9318b8d58606dee40433969e87bd47c0",
  "48783eb8fed2c5c13b713d9a529d719d7f53f82ab836ed791f04140c89e37c7f",
  "e08bd24e574e52975e71ee6bc04fda6815ea24029bb8517caad01cd284bd630e",
  "3c248829e4cc262b28d361613e637479e4a763be43600ca3d49c1024039c0115",
  "1d366263d25e4180b8d3fe1936749c74bad56096240747e3f6a5a4c04150f848"
]);
async function pages(file) {
  if (file.size > 24000000) throw Error("Size");
  const bytes = await file.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (!approved.has(Array.from(hash, n => n.toString(16).padStart(2,"0")).join("")))
    throw Error("Package");
  // These two ZIPs use local headers with explicit lengths and raw deflate.
  const view = new DataView(bytes);
  const result = new Map();
  let i = 0;
  while (view.getUint32(i,true) === 0x04034b50) {
    const size = view.getUint32(i+18,true);
    const len = view.getUint16(i+26,true);
    const name = new TextDecoder().decode(new Uint8Array(bytes,i+30,len));
    const start = i+30+len+view.getUint16(i+28,true);
    i = start+size;
    if (!/^(versions\/[a-f0-9]{64}\/)?index\.html$/.test(name)) continue;
    const stream = new Blob([bytes.slice(start,i)]).stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    result.set(name,await new Response(stream).text());
  }
  return result;
}
const picker = document.getElementById("file");
picker.onchange = async () => {
  if (!picker.files.length) return;
  picker.disabled = true;
  try {
    const files = await pages(picker.files[0]);
    const snapshot = document.createElement("script");
    snapshot.type = "application/json";
    snapshot.id = "snapshot";
    snapshot.textContent = files.get("index.html")
      .split('<script type="application/json" id="snapshot">')[1].split("</script>")[0];
    JSON.parse(snapshot.textContent);
    // Restore inert data only from the exact approved archive. Never run its app.
    const extra = [];
    for (const id of ["daily-bars","review-dates","lab-aggregate"]) {
      const block = files.get("index.html").split('<script type="application/json" id="'+id+'">')[1];
      if (!block) continue;
      const node = document.createElement("script");
      node.type="application/json";node.id=id;node.textContent=block.split("</script>")[0];
      JSON.parse(node.textContent);extra.push(node);
    }
    const app = document.createElement("script");
    app.src = "./app.js";
    app.onload = () => {
      for (const a of document.querySelectorAll('#archive a[href^="versions/"]')) {
        const html = files.get(a.getAttribute("href"));
        if (!html) { a.removeAttribute("href"); continue; }
        a.href = URL.createObjectURL(new Blob([html],{type:"text/html"}));
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
    };
    app.onerror = () => { document.body.textContent = "Dashboard script unavailable. Reload to retry."; };
    document.body.replaceChildren(document.getElementById("shell").content.cloneNode(true),snapshot,...extra,app);
  } catch {
    document.getElementById("failure").textContent =
      "Unable to open. Use the original unmodified private ZIP and a current browser.";
    picker.value = "";
    picker.disabled = false;
  }
};
