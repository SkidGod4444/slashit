// The address ends in the code. Vercel only shows this page for something that looks like one.
const code = location.pathname.split("/").pop();
document.querySelector("a").href += code;
const spelled = document.querySelector("strong");
if (spelled) spelled.textContent = code.replace("-", "").toUpperCase().replace(/^(.{4})/, "$1-");
