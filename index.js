////////////////////////////////////
/// Youtube player in background ///
////////////////////////////////////

let ytPlayer = null;
let currentPlayingTitle = null;
let isAPIReady = false;

/// Adauga script in html -> https://developers.google.com/youtube/iframe_api_reference
(function loadYouTubeAPI() {
    const tag = document.createElement('script');
    tag.src = "https://www.youtube.com/iframe_api";
    const firstScriptTag = document.getElementsByTagName('script')[0];
    firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
})();

/// Seteaza variabila isAPIReady dupa descarcarea API-ului
window.onYouTubeIframeAPIReady = function() {
    isAPIReady = true;
};

/// Creeaza containerul si initializeaza playerul
function initializePlayer(videoId, callback) {
    let container = document.getElementById('youtube-player-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'youtube-player-container';
        /// Ascuns doar vizual
        container.style.position = 'fixed';
        container.style.width = '200px';
        container.style.height = '200px';
        container.style.left = '-500px';
        container.style.top = '-500px';
        container.style.opacity = '0.01';
        document.body.appendChild(container);
    }

    /// Div ce va fi transformat in iframe de catre api
    const playerDiv = document.createElement('div');
    playerDiv.id = 'yt-placeholder';
    container.appendChild(playerDiv);

    ytPlayer = new YT.Player('yt-placeholder', {
        height: '100%',
        width: '100%',
        videoId: videoId,
        playerVars: {
            'autoplay': 1,
            'controls': 0,
            'disablekb': 1,
            'fs': 0,
            'rel': 0
        },
        events: {
            'onReady': (event) => {
                event.target.playVideo();
                if (callback) callback();
            }
        }
    });
}

/// Extrage id din youtube link
function getYouTubeId(url) {
    if (!url || url === 'LINK') return null;
    if (/^[a-zA-Z0-9_-]{11}$/.test(url)) return url;
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
}

/// Play/Pause
function playYouTubeVideo(titleElement, youtubeUrl) {
    /// Verifica api
    if (!isAPIReady) {
        console.log("YouTube API se încarcă încă... mai încearcă o dată.");
        return;
    }

    /// Verifica youtube id
    const videoId = getYouTubeId(youtubeUrl);
    if (!videoId) {
        alert('Link-ul de YouTube adăugat nu este valid!');
        return;
    }

    /// Daca dam click pe o piesa care ruleaza
    if (currentPlayingTitle === titleElement) {
        if (ytPlayer && typeof ytPlayer.getPlayerState === 'function') {
            const state = ytPlayer.getPlayerState();
            if (state === YT.PlayerState.PLAYING) {
                ytPlayer.pauseVideo();
                titleElement.classList.remove('playing');
            } else {
                ytPlayer.playVideo();
                titleElement.classList.add('playing');
            }
        }
        return;
    }

    /// Daca era o alta piesa pornita anterior
    if (currentPlayingTitle) {
        currentPlayingTitle.classList.remove('playing');
    }

    /// La prima rulare
    if (!ytPlayer) {
        initializePlayer(videoId, () => {
            titleElement.classList.add('playing');
            currentPlayingTitle = titleElement;
        });
    } else {
        ytPlayer.loadVideoById(videoId);
        ytPlayer.playVideo();
        titleElement.classList.add('playing');
        currentPlayingTitle = titleElement;
    }
}

///////////////////////////////////
/// Move the section to the top ///
///////////////////////////////////

function totop(target) {
    const element = target.currentTarget ? target.currentTarget : target;
    const section = element.closest('section');
    if (section) {
        const parentContainer = section.parentElement;
        parentContainer.prepend(section);
    }
}

/////////////////////
/// Search a song ///
/////////////////////

function searchTheSong() {
    const searchInput = document.getElementById('searchInput');
    const searchText = searchInput.value.trim().toLowerCase();
    const h2Elements = document.querySelectorAll('section h2');
    
    if (searchText === '') {
        return;
    }
    
    h2Elements.forEach(function(h2) {
        const text = h2.textContent.trim().toLowerCase();
        if (text.includes(searchText)) {
            const section = h2.closest('section');
            section.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }
    });
}

function playTheSong(event) {
    if (event.key === 'Enter') {
        const searchInput = document.getElementById('searchInput');
        const searchInputLower = searchInput.value.trim().toLowerCase();

        if (searchInputLower === '') {
            return;
        }

        const songTitles = document.querySelectorAll('h2[data-youtube]');
        let matchedTitle = null;

        songTitles.forEach(function(title) {
            const text = title.textContent.trim().toLowerCase();
            if (text.includes(searchInputLower) && !matchedTitle) {
                matchedTitle = title;
            }
        });

        if (matchedTitle) {
            const youtubeurl = matchedTitle.getAttribute('data-youtube');

            totop(matchedTitle);

            const section = matchedTitle.closest('section');
            if (section) {
                section.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }

            if (youtubeurl) {
                playYouTubeVideo(matchedTitle, youtubeurl);
            }
        }

        searchInput.value = '';
    }
}

///////////
/// DOM ///
///////////

function getApiOrigin() {
    if (window.location.protocol === "file:") {
        return "http://localhost:3000";
    }
    const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (isLocal && window.location.port !== "3000") {
        return "http://localhost:3000";
    }
    return window.location.origin;
}

const API_ORIGIN = getApiOrigin();
const TOKEN_STORAGE_KEY = "chords_jwt";
let currentView = "catalog";

function getAuthToken() {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
}

function setAuthToken(token) {
    if (token) {
        localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
}

function parseChordsTextarea(rawText) {
    const lines = String(rawText || "").split(/\r?\n/);
    const sections = [];
    let currentSection = null;

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (/^[SRBCIO]$/i.test(line)) {
            currentSection = { section: line.toUpperCase(), chords: "" };
            sections.push(currentSection);
        } else {
            if (!currentSection) {
                currentSection = { section: "S", chords: "" };
                sections.push(currentSection);
            }
            currentSection.chords = currentSection.chords
                ? `${currentSection.chords}\n${line}`
                : line;
        }
    }
    return sections;
}

document.addEventListener('DOMContentLoaded', function() {
    /// Completeaza automat formularul de adaugare piesa
    const songTitleInput = document.getElementById("songTitle");
    const songArtistInput = document.getElementById("songArtist");
    const songKeyInput = document.getElementById("songKey");
    const songLinkInput = document.getElementById("songLink");
    const songChordsInput = document.getElementById("songChords");
    const songLyricsInput = document.getElementById("songLyrics");
    const songVisibilityInput = document.getElementById("songVisibility");
    const addSongForm = document.getElementById("addSongForm");
    const formStatus = document.getElementById("formStatus");
    const autoFillBtn = document.getElementById("autoFillBtn");

    const googleBtnContainer = document.getElementById("googleBtnContainer");
    const userBadge = document.getElementById("userBadge");
    const logoutBtn = document.getElementById("logoutBtn");
    const tabCatalogBtn = document.getElementById("tabCatalogBtn");
    const tabMySongsBtn = document.getElementById("tabMySongsBtn");
    const rrfSearchBtn = document.getElementById("rrfSearchBtn");
    const chordsContainer = document.getElementById("chords");

    if (songTitleInput && songKeyInput && autoFillBtn) {
        autoFillBtn.addEventListener("click", async () => {
            const title = songTitleInput.value.trim();
            const artist = songArtistInput ? songArtistInput.value.trim() : "";
            if (!title) {
                songKeyInput.focus();
                songKeyInput.placeholder = "Scrie intai titlul piesei!";
                return;
            }
            const originalBtnText = autoFillBtn.textContent;
            autoFillBtn.disabled = true;
            autoFillBtn.textContent = "Se cauta...";
            songKeyInput.value = "";
            if (songLinkInput) {
                songLinkInput.value = "";
            }
            try {
                const response = await fetch(`${API_ORIGIN}/api/auto-complete`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, artist })
                });
                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data.error);
                }
                songKeyInput.value = data.majorKey || "";
                if (songLinkInput && data.youtubeUrl) {
                    const validId = typeof getYouTubeId === "function" ? getYouTubeId(data.youtubeUrl) : true;
                    songLinkInput.value = validId ? data.youtubeUrl : "";
                }
            } catch (err) {
                console.error(err);
                songKeyInput.placeholder = "Eroare la preluarea gamei";
            } finally {
                autoFillBtn.disabled = false;
                autoFillBtn.textContent = originalBtnText;
            }
        });
    }

    function appendMultilineText(parent, text) {
        const lines = String(text || "").split("\n");
        lines.forEach((line, idx) => {
            if (idx > 0) {
                parent.appendChild(document.createElement("br"));
            }
            parent.appendChild(document.createTextNode(line));
        });
    }

    function bindSongEvents(root = document) {
        /// Muta piesa sus la click pe gama
        const toTopButtons = root.querySelectorAll('.AddToTop');
        toTopButtons.forEach(function(button) {
            button.addEventListener('click', totop);
        });

        /// Ruleaza sau pune pauza la click pe titlul piesei
        const songTitles = root.querySelectorAll('h2[data-youtube]');
        songTitles.forEach(title => {
            title.addEventListener('click', function() {
                const youtubeUrl = this.getAttribute('data-youtube');
                if (youtubeUrl) {
                    playYouTubeVideo(this, youtubeUrl);
                }
            });
        });
    }

    function renderSongsFromDb(songs, container, { isMySongs = false } = {}) {
        container.innerHTML = "";
        if (!Array.isArray(songs) || songs.length === 0) {
            const emptyMsg = document.createElement("p");
            emptyMsg.textContent = isMySongs
                ? "Nu ai nicio cântare salvată încă."
                : "Nu s-au găsit cântări.";
            container.appendChild(emptyMsg);
            return;
        }

        for (const song of songs) {
            const sectionEl = document.createElement("section");

            const titleDiv = document.createElement("div");
            titleDiv.className = "Title";

            const strongEl = document.createElement("strong");
            strongEl.className = "AddToTop";
            strongEl.textContent = song.key || "";
            titleDiv.appendChild(strongEl);

            const h2El = document.createElement("h2");
            if (song.youtubeUrl) {
                h2El.setAttribute("data-youtube", song.youtubeUrl);
            }
            h2El.textContent = song.title || "";
            titleDiv.appendChild(h2El);

            if (isMySongs) {
                const badge = document.createElement("span");
                badge.style.fontSize = "0.75rem";
                badge.style.marginLeft = "8px";
                badge.textContent = song.visibility === "public" ? "[Public]" : "[Privat]";
                titleDiv.appendChild(badge);

                const delBtn = document.createElement("button");
                delBtn.type = "button";
                delBtn.textContent = "Șterge";
                delBtn.style.marginLeft = "8px";
                delBtn.addEventListener("click", async () => {
                    const token = getAuthToken();
                    if (!token) return;
                    const res = await fetch(`${API_ORIGIN}/api/user/songs/${song.id}`, {
                        method: "DELETE",
                        headers: { Authorization: `Bearer ${token}` }
                    });
                    if (res.ok) {
                        await loadMySongs();
                    }
                });
                titleDiv.appendChild(delBtn);
            } else if (getAuthToken()) {
                const saveBtn = document.createElement("button");
                saveBtn.type = "button";
                saveBtn.textContent = "Salvează";
                saveBtn.style.marginLeft = "8px";
                saveBtn.addEventListener("click", async () => {
                    const token = getAuthToken();
                    const res = await fetch(`${API_ORIGIN}/api/user/songs`, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${token}`
                        },
                        body: JSON.stringify({
                            title: song.title,
                            artist: song.artist || "",
                            key: song.key || "",
                            youtubeUrl: song.youtubeUrl || "",
                            sections: song.sections || [],
                            lyrics: song.lyrics || "",
                            visibility: "private"
                        })
                    });
                    if (res.ok) {
                        saveBtn.textContent = "Salvat!";
                        saveBtn.disabled = true;
                    }
                });
                titleDiv.appendChild(saveBtn);
            }

            const songDiv = document.createElement("div");
            songDiv.className = "Song";

            const chordsDiv = document.createElement("div");
            chordsDiv.className = "SongChords";
            for (const sec of song.sections || []) {
                const pEl = document.createElement("p");
                const spanEl = document.createElement("span");
                spanEl.textContent = sec.section || "S";
                pEl.appendChild(spanEl);
                appendMultilineText(pEl, sec.chords || "");
                chordsDiv.appendChild(pEl);
            }

            const lyricsDiv = document.createElement("div");
            lyricsDiv.className = "SongLyrics";
            const paragraphs = String(song.lyrics || "").split(/\n{2,}/).filter(Boolean);
            for (const para of paragraphs) {
                const pEl = document.createElement("p");
                appendMultilineText(pEl, para);
                lyricsDiv.appendChild(pEl);
            }

            songDiv.appendChild(chordsDiv);
            songDiv.appendChild(lyricsDiv);
            sectionEl.appendChild(titleDiv);
            sectionEl.appendChild(songDiv);
            container.appendChild(sectionEl);
        }
    }

    async function loadCatalogSongs() {
        currentView = "catalog";
        if (!chordsContainer) return;
        try {
            const res = await fetch(`${API_ORIGIN}/api/songs`);
            const songs = res.ok ? await res.json() : null;
            if (Array.isArray(songs) && songs.length > 0) {
                renderSongsFromDb(songs, chordsContainer, { isMySongs: false });
                bindSongEvents(chordsContainer);
            }
        } catch {
            /// Cantarile statice din index.html raman afisate
        }
    }

    async function loadMySongs() {
        const token = getAuthToken();
        if (!token || !chordsContainer) return;
        currentView = "my-songs";
        try {
            const res = await fetch(`${API_ORIGIN}/api/user/songs`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) return;
            const songs = await res.json();
            renderSongsFromDb(songs, chordsContainer, { isMySongs: true });
            bindSongEvents(chordsContainer);
        } catch (err) {
            console.error("Failed to load user songs:", err);
        }
    }

    function updateAuthUi(user) {
        if (user) {
            if (googleBtnContainer) googleBtnContainer.style.display = "none";
            if (userBadge) {
                userBadge.textContent = user.name || user.email;
                userBadge.style.display = "inline";
            }
            if (logoutBtn) logoutBtn.style.display = "inline-block";
            if (tabMySongsBtn) tabMySongsBtn.style.display = "inline-block";
        } else {
            if (googleBtnContainer) googleBtnContainer.style.display = "block";
            if (userBadge) userBadge.style.display = "none";
            if (logoutBtn) logoutBtn.style.display = "none";
            if (tabMySongsBtn) tabMySongsBtn.style.display = "none";
        }
    }

    async function initGoogleAuth() {
        const token = getAuthToken();
        if (token) {
            try {
                const res = await fetch(`${API_ORIGIN}/api/auth/me`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                if (res.ok) {
                    const data = await res.json();
                    updateAuthUi(data.user);
                } else {
                    setAuthToken(null);
                    updateAuthUi(null);
                }
            } catch {
                updateAuthUi(null);
            }
        } else {
            updateAuthUi(null);
        }

        try {
            const cfgRes = await fetch(`${API_ORIGIN}/api/auth/config`);
            const cfg = cfgRes.ok ? await cfgRes.json() : {};
            if (cfg.googleClientId && window.google?.accounts?.id && googleBtnContainer) {
                window.google.accounts.id.initialize({
                    client_id: cfg.googleClientId,
                    callback: async (response) => {
                        const loginRes = await fetch(`${API_ORIGIN}/api/auth/google`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ idToken: response.credential })
                        });
                        if (loginRes.ok) {
                            const data = await loginRes.json();
                            setAuthToken(data.token);
                            updateAuthUi(data.user);
                            if (currentView === "catalog") {
                                await loadCatalogSongs();
                            }
                        }
                    }
                });
                window.google.accounts.id.renderButton(googleBtnContainer, {
                    theme: "outline",
                    size: "medium"
                });
            }
        } catch {
            // Google Sign-In script not configured yet
        }
    }

    if (logoutBtn) {
        logoutBtn.addEventListener("click", async () => {
            setAuthToken(null);
            updateAuthUi(null);
            await loadCatalogSongs();
        });
    }

    if (tabCatalogBtn) {
        tabCatalogBtn.addEventListener("click", loadCatalogSongs);
    }
    if (tabMySongsBtn) {
        tabMySongsBtn.addEventListener("click", loadMySongs);
    }

    if (addSongForm) {
        addSongForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const token = getAuthToken();
            if (!token) {
                if (formStatus) formStatus.textContent = "Autentifică-te cu Google pentru a salva cântarea.";
                return;
            }
            const title = songTitleInput ? songTitleInput.value.trim() : "";
            if (!title) return;

            const payload = {
                title,
                artist: songArtistInput ? songArtistInput.value.trim() : "",
                key: songKeyInput ? songKeyInput.value.trim() : "",
                youtubeUrl: songLinkInput ? songLinkInput.value.trim() : "",
                sections: parseChordsTextarea(songChordsInput ? songChordsInput.value : ""),
                lyrics: songLyricsInput ? songLyricsInput.value.trim() : "",
                visibility: songVisibilityInput ? songVisibilityInput.value : "private"
            };

            if (formStatus) formStatus.textContent = "Se salvează...";
            try {
                const res = await fetch(`${API_ORIGIN}/api/user/songs`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                if (!res.ok) {
                    throw new Error(data.error || "Eroare la salvare");
                }
                if (formStatus) {
                    formStatus.textContent = payload.visibility === "public"
                        ? "Salvat și publicat în Azure Cosmos DB (RRF)!"
                        : "Salvat privat în contul tău!";
                }
                addSongForm.reset();
                await loadMySongs();
            } catch (err) {
                if (formStatus) formStatus.textContent = err.message;
            }
        });
    }

    const searchInput = document.getElementById('searchInput');
    if (rrfSearchBtn && searchInput && chordsContainer) {
        rrfSearchBtn.addEventListener("click", async () => {
            const q = searchInput.value.trim();
            if (!q) {
                await loadCatalogSongs();
                return;
            }
            try {
                const res = await fetch(`${API_ORIGIN}/api/search?q=${encodeURIComponent(q)}&limit=10`);
                if (!res.ok) return;
                const data = await res.json();
                const songResults = (data.results || []).filter((r) => r.tip === "cantec");
                renderSongsFromDb(songResults, chordsContainer, { isMySongs: false });
                bindSongEvents(chordsContainer);
            } catch (err) {
                console.error("RRF search failed:", err);
            }
        });
    }

    bindSongEvents(document);
    loadCatalogSongs();
    initGoogleAuth();

    /// Muta piesa sus, ruleaza in fundal piesa si goleste bara de cautare la enter
    if (searchInput) {
        searchInput.addEventListener('input', searchTheSong);
        searchInput.addEventListener('keydown', playTheSong);
    }
});
