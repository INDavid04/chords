const API_ORIGIN = "https://indavid04chords.duckdns.org";

const status_el = document.getElementById("status-el");
const result_el = document.getElementById("result-el");
const key_el = document.getElementById("key-el");
const prog_el = document.getElementById("prog-el");

let currentVideoId = null;
let authPromise = null;
let sessionVerified = false;

function getStorage(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function setStorage(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

function extractYoutubeId(rawUrl) {
    if (!rawUrl) return null;
    try {
        const u = new URL(rawUrl);
        if (u.hostname === "youtu.be") return u.pathname.slice(1);
        if (u.hostname.endsWith("youtube.com")) {
            if (u.pathname === "/watch") return u.searchParams.get("v");
            if (u.pathname.startsWith("/shorts") || u.pathname.startsWith("/embed")) {
                return u.pathname.split("/")[2];
            }
        }
    } catch {
        return null;
    }
    return null;
}

function showStatus(text) {
    status_el.textContent = text;
    status_el.classList.remove("hidden");
    result_el.classList.add("hidden");
}

function showAnalysis(data) {
    status_el.classList.add("hidden");
    result_el.classList.remove("hidden");
    key_el.textContent = `${data.progressionName || "Progresie"} in ${data.key || "?"}`;
    if (Array.isArray(data.progressionDegrees)) {
        prog_el.textContent = data.progressionDegrees.join(" - ");
    }
}

async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab || null;
}

async function fetchGoogleClientId() {
    const res = await fetch(`${API_ORIGIN}/api/auth/config`);
    if (!res.ok) throw new Error("Nu s-a putut obține configurarea Google.");
    const { googleClientId } = await res.json();
    if (!googleClientId) throw new Error("GOOGLE_CLIENT_ID nu este configurat pe server.");
    return googleClientId;
}

function launchGoogleOAuth(clientId) {
    const redirectUri = chrome.identity.getRedirectURL();
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "token");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("prompt", "select_account");

    return new Promise((resolve, reject) => {
        chrome.identity.launchWebAuthFlow(
            { url: authUrl.toString(), interactive: true },
            (responseUrl) => {
                if (chrome.runtime.lastError || !responseUrl) {
                    return reject(new Error(chrome.runtime.lastError?.message || "Autentificare anulată."));
                }
                const hash = new URL(responseUrl).hash.slice(1);
                const params = new URLSearchParams(hash);
                const accessToken = params.get("access_token");
                if (!accessToken) {
                    return reject(new Error("Lipsește access_token din răspunsul Google."));
                }
                resolve(accessToken);
            }
        );
    });
}

async function ensureAuthenticated() {
    if (authPromise) return authPromise;

    authPromise = (async () => {
        const { jwt } = await getStorage(["jwt"]);
        if (jwt) {
            if (sessionVerified) return jwt;
            const meRes = await fetch(`${API_ORIGIN}/api/auth/me`, {
                headers: { Authorization: `Bearer ${jwt}` }
            });
            if (meRes.ok) {
                sessionVerified = true;
                return jwt;
            }
            await setStorage({ jwt: null });
        }

        showStatus("Conectare cu Google...");
        const clientId = await fetchGoogleClientId();
        const accessToken = await launchGoogleOAuth(clientId);

        const loginRes = await fetch(`${API_ORIGIN}/api/auth/google`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accessToken })
        });
        if (!loginRes.ok) {
            throw new Error("Autentificarea pe server a eșuat.");
        }

        const { token } = await loginRes.json();
        await setStorage({ jwt: token });
        sessionVerified = true;
        return token;
    })().finally(() => {
        authPromise = null;
    });

    return authPromise;
}

async function handleTab(tab) {
    let jwt;
    try {
        jwt = await ensureAuthenticated();
    } catch (err) {
        showStatus(`Eroare autentificare: ${err.message}`);
        return;
    }

    const videoId = extractYoutubeId(tab?.url);
    if (!videoId) {
        currentVideoId = null;
        showStatus("Deschide un videoclip YouTube.");
        return;
    }

    if (videoId === currentVideoId && !result_el.classList.contains("hidden")) {
        return;
    }

    currentVideoId = videoId;

    try {
        const cachedRes = await fetch(`${API_ORIGIN}/api/analyses/${encodeURIComponent(videoId)}`, {
            headers: { Authorization: `Bearer ${jwt}` }
        });

        if (cachedRes.ok) {
            const cachedData = await cachedRes.json();
            if (videoId === currentVideoId) showAnalysis(cachedData);
            return;
        }

        if (videoId === currentVideoId) {
            showStatus("Analyzing audio...");
        }

        const analyzeRes = await fetch(`${API_ORIGIN}/api/analyses`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${jwt}`
            },
            body: JSON.stringify({
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`
            })
        });

        if (!analyzeRes.ok) {
            throw new Error(`Server error (${analyzeRes.status})`);
        }

        const freshData = await analyzeRes.json();
        if (videoId === currentVideoId) showAnalysis(freshData);
    } catch (err) {
        if (videoId === currentVideoId) {
            showStatus(`Eroare: ${err.message}`);
        }
    }
}

const initialTab = await getActiveTab();
await handleTab(initialTab);

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (!changeInfo.url) return;
    const activeTab = await getActiveTab();
    if (activeTab && activeTab.id === tabId) {
        await handleTab(tab);
    }
});

chrome.tabs.onActivated.addListener(async () => {
    const activeTab = await getActiveTab();
    await handleTab(activeTab);
});
