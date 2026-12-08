import express from "express"
import fs from "node:fs/promises"
import path from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const execFileAsync = promisify(execFile)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const PORT = 3000

// Ajusteaza calea catre python-ul din venv-ul tau daca este necesar
const PYTHON_BIN = process.env.PYTHON_BIN || "python3"
const SCRIPT_PATH = path.resolve(__dirname, "../mir/analyze.py")
const CACHE_PATH = path.join(__dirname, "analyses-cache.json")

app.use(express.json())

async function loadCache() {
    try {
        const raw = await fs.readFile(CACHE_PATH, "utf-8")
        return JSON.parse(raw)
    } catch {
        return {}
    }
}

async function saveCache(cacheObj) {
    await fs.writeFile(CACHE_PATH, JSON.stringify(cacheObj, null, 2), "utf-8")
}

app.get("/api/analyses/:videoId", async (req, res) => {
    const { videoId } = req.params
    const cache = await loadCache()

    if (!cache[videoId]) {
        return res.status(404).json({ error: "Not found in cache" })
    }

    return res.json(cache[videoId])
})

app.post("/api/analyses", async (req, res) => {
    const { videoId, url } = req.body || {}
    if (!videoId || !url) {
        return res.status(400).json({ error: "videoId and url are required" })
    }

    try {
        const { stdout } = await execFileAsync(PYTHON_BIN, [SCRIPT_PATH, url, "--json"], {
            maxBuffer: 10 * 1024 * 1024
        })
        const parsed = JSON.parse(stdout.trim())
        const entry = {
            videoId,
            key: parsed.key,
            progressionName: parsed.progressionName,
            progressionDegrees: parsed.progressionDegrees,
            analyzedAt: new Date().toISOString()
        }

        const cache = await loadCache()
        cache[videoId] = entry
        await saveCache(cache)

        return res.status(201).json(entry)
    } catch (err) {
        console.error("Analysis error:", err)
        return res.status(500).json({ error: "Failed to analyze YouTube audio" })
    }
})

app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`)
})
