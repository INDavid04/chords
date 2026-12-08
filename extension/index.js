const API_BASE = "http://localhost:3000/api/analyses"
const status_el = document.getElementById("status-el")
const result_el = document.getElementById("result-el")
const key_el = document.getElementById("key-el")
const prog_el = document.getElementById("prog-el")

let currentVideoId = null

function extractYoutubeId(rawUrl) {
    if (!rawUrl) {
        return null
    }

    const u = new URL(rawUrl)

    if (u.hostname === "youtu.be") {
        return u.pathname.slice(1)
    }

    if (u.hostname.endsWith("youtube.com")) {
        if (u.pathname === "/watch") {
            return u.searchParams.get("v")
        }

        if (u.pathname.startsWith("/shorts") || u.pathname.startsWith("/embed")) {
            return u.pathname.split("/")[2]
        }
    }

    return null
}

function showStatus(text) {
    status_el.textContent = text
    status_el.classList.remove("hidden")
    result_el.classList.add("hidden")
}

function showAnalysis(data) {
    status_el.classList.add("hidden")
    result_el.classList.remove("hidden")
    key_el.textContent = `${data.progressionName} in ${data.key}`
    if (data.progressionName && Array.isArray(data.progressionDegrees)) {
        prog_el.textContent = `${data.progressionDegrees.join(" - ")}`
    }
}

async function getActiveTab() {
    const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true
    })
    return tab || null
}

async function handleTab(tab) {
    const videoId = extractYoutubeId(tab?.url)
    
    if (videoId === currentVideoId && !result_el.classList.contains("hidden")) {
        return
    }

    currentVideoId = videoId

    try {
        const cachedRes = await fetch(`${API_BASE}/${encodeURIComponent(videoId)}`)

        if (cachedRes.ok) {
            const cachedData = await cachedRes.json()

            if (videoId === currentVideoId) {
                showAnalysis(cachedData)
            }

            return
        }

        if (videoId === currentVideoId) {
            showStatus("Analyzing audio...")
        }

        const analyzeRes = await fetch(API_BASE, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`
            })
        })

        if (!analyzeRes.ok) {
            throw new Error(`Server error (${analyzeRes.status})`)
        }

        const freshData = await analyzeRes.json()

        if (videoId === currentVideoId) {
            showAnalysis(freshData)
        }
    } catch (err) {
        if (videoId === currentVideoId) {
            showStatus(`Something went wrong: ${err.message}`)
        }
    }
}

const initialTab = await getActiveTab()
await handleTab(initialTab) 

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (!changeInfo.url) {
        return
    }

    const activeTab = await getActiveTab()

    if (activeTab && activeTab.id === tabId) {
        await handleTab(tab)
    }
})

chrome.tabs.onActivated.addListener(async () => {
    const activeTab = await getActiveTab()
    await handleTab(activeTab)
})
