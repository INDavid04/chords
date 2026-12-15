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
            },
            'onStateChange': (event) => {
                if (!currentPlayingTitle) return;
                if (event.data === YT.PlayerState.PLAYING) {
                    currentPlayingTitle.classList.add('playing');
                } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
                    currentPlayingTitle.classList.remove('playing');
                }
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
        event.preventDefault();
        const searchInput = document.getElementById('searchInput');
        const searchInputLower = searchInput.value.trim().toLowerCase();

        if (searchInputLower === '') {
            return;
        }

        const activeRoot = currentView === "lists"
            ? document.getElementById("myListsPanel")
            : document.getElementById("chords");
        const songTitles = (activeRoot || document).querySelectorAll('h2[data-youtube]');
        let matchedTitle = null;

        songTitles.forEach(function(title) {
            const text = title.textContent.trim().toLowerCase();
            if (text.includes(searchInputLower) && !matchedTitle) {
                matchedTitle = title;
            }
        });

        if (matchedTitle) {
            const youtubeurl = matchedTitle.getAttribute('data-youtube');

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

const IS_STATIC_HOST = window.location.hostname.endsWith("github.io");
const PUBLIC_GOOGLE_CLIENT_ID = "714524545032-ellngebfvsrfal06h2hjhaaocr97u8m9.apps.googleusercontent.com";
const FIREBASE_WEB_CONFIG = {
    apiKey: "AIzaSyCh975kwDsg_lG5PhM-ZKDEZy6tmhHuTpM",
    authDomain: "chords-ece4f.firebaseapp.com",
    projectId: "chords-ece4f",
    storageBucket: "chords-ece4f.firebasestorage.app",
    messagingSenderId: "1031329755733",
    appId: "1:1031329755733:web:2e62444e5e1a31ff331adc"
};

let firebaseClientsPromise = null;
let staticCurrentGoogleSub = null;

async function getFirebaseClients() {
    if (!firebaseClientsPromise) {
        firebaseClientsPromise = (async () => {
            const base = "https://www.gstatic.com/firebasejs/11.1.0";
            const [appMod, authMod, fsMod] = await Promise.all([
                import(`${base}/firebase-app.js`),
                import(`${base}/firebase-auth.js`),
                import(`${base}/firebase-firestore.js`)
            ]);
            const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(FIREBASE_WEB_CONFIG);
            const auth = authMod.getAuth(app);
            const db = fsMod.getFirestore(app);
            return { app, auth, db, authMod, fsMod };
        })();
    }
    return firebaseClientsPromise;
}

function getStaticGoogleSub(fbUser) {
    if (!fbUser) return null;
    const googleProvider = Array.isArray(fbUser.providerData)
        ? fbUser.providerData.find((p) => p.providerId === "google.com")
        : null;
    return (googleProvider && googleProvider.uid) || fbUser.uid || null;
}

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
let currentView = "home";
let searchMode = "exact";
let userLists = [];
let initialChordsHtml = "";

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
    const songDestinationInput = document.getElementById("songDestination");
    const existingListGroup = document.getElementById("existingListGroup");
    const existingListSelect = document.getElementById("existingListSelect");
    const newListGroup = document.getElementById("newListGroup");
    const newListNameInput = document.getElementById("newListNameInput");
    const addSongForm = document.getElementById("addSongForm");
    const formStatus = document.getElementById("formStatus");
    const autoFillBtn = document.getElementById("autoFillBtn");

    const googleAuthWrap = document.getElementById("googleAuthWrap");
    const googleBtnContainer = document.getElementById("googleBtnContainer");
    const logoutBtn = document.getElementById("logoutBtn");
    const listsNavGroup = document.getElementById("listsNavGroup");
    const myListsDropdown = document.getElementById("myListsDropdown");
    const deleteListBtn = document.getElementById("deleteListBtn");
    const listSongSelect = document.getElementById("listSongSelect");
    const deleteListSongBtn = document.getElementById("deleteListSongBtn");
    const myListsPanel = document.getElementById("myListsPanel");
    const searchModeToggleBtn = document.getElementById("searchModeToggleBtn");
    const chordsContainer = document.getElementById("chords");
    if (chordsContainer) {
        initialChordsHtml = chordsContainer.innerHTML;
    }

    async function analyzeYoutubeWithMir(title, artist, youtubeUrl) {
        openRrfModalLoading(`Se verifică baza de date și se analizează audio (MIR)...`, "Analiză audio (MIR)");
        try {
            const headers = { "Content-Type": "application/json" };
            const token = getAuthToken();
            if (token) headers.Authorization = `Bearer ${token}`;

            const response = await fetch(`${API_ORIGIN}/api/auto-complete`, {
                method: "POST",
                headers,
                body: JSON.stringify({ title, artist, youtubeUrl })
            });
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.details || data.error || "Eroare la analiza MIR");
            }
            if (songLinkInput && data.youtubeUrl) {
                songLinkInput.value = data.youtubeUrl;
            }
            songKeyInput.value = data.majorKey || "";

            if (data.foundInDb) {
                if (songTitleInput && data.title) songTitleInput.value = data.title;
                if (songArtistInput && data.artist) songArtistInput.value = data.artist;
                if (songChordsInput && Array.isArray(data.sections) && data.sections.length > 0) {
                    songChordsInput.value = data.sections
                        .map((s) => `${s.section || "S"}\n${s.chords || ""}`)
                        .join("\n") + "\n";
                }
                if (songLyricsInput && data.lyrics !== undefined) {
                    songLyricsInput.value = data.lyrics || "";
                }
                if (formStatus) {
                    const lyricsLen = (data.lyrics || "").length;
                    formStatus.textContent = `Încărcat din baza de date (${data.source || "DB"}, versuri: ${lyricsLen} caractere) — gata de editare!`;
                }
            } else {
                if (songChordsInput && Array.isArray(data.progressionDegrees) && data.progressionDegrees.length > 0) {
                    songChordsInput.value = `S\n${data.progressionDegrees.join(" - ")}\n`;
                }
                if (formStatus) {
                    formStatus.textContent = data.progressionName
                        ? `Completat automat (Gama: ${data.majorKey}, Progresie: ${data.progressionName}).`
                        : `Completat automat (Gama: ${data.majorKey}).`;
                }
            }
            closeRrfModal();
        } catch (err) {
            console.error(err);
            if (pianoLoader) pianoLoader.style.display = "none";
            if (rrfModalResults) {
                rrfModalResults.innerHTML = `<p class="rrf-modal-status">Eroare MIR: ${err.message}</p>`;
            }
            if (formStatus) formStatus.textContent = `Eroare MIR: ${err.message}`;
        }
    }

    if (songKeyInput && autoFillBtn) {
        autoFillBtn.addEventListener("click", async () => {
            if (IS_STATIC_HOST) {
                const msg = "Analiza automată MIR nu poate fi folosită încă aici (este disponibilă pe localhost:3000).";
                openRrfModalLoading("", "Analiză audio (MIR)");
                if (pianoLoader) pianoLoader.style.display = "none";
                if (rrfModalResults) {
                    rrfModalResults.innerHTML = `<p class="rrf-modal-status">${msg}</p>`;
                }
                if (formStatus) formStatus.textContent = msg;
                return;
            }
            const title = songTitleInput ? songTitleInput.value.trim() : "";
            const artist = songArtistInput ? songArtistInput.value.trim() : "";
            const youtubeUrl = songLinkInput ? songLinkInput.value.trim() : "";
            if (!youtubeUrl && !title) {
                if (formStatus) formStatus.textContent = "Introdu titlul piesei (sau link-ul YouTube) pentru analiză MIR.";
                if (songTitleInput) songTitleInput.focus();
                return;
            }

            autoFillBtn.disabled = true;
            try {
                if (youtubeUrl) {
                    await analyzeYoutubeWithMir(title, artist, youtubeUrl);
                    return;
                }

                openRrfModalLoading("Se caută variante pe YouTube...", `Alege varianta YouTube: „${title}”`);
                const ytRes = await fetch(`${API_ORIGIN}/api/youtube-search`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, artist })
                });
                const ytData = await ytRes.json();
                if (!ytRes.ok) {
                    throw new Error(ytData.error || "Căutarea pe YouTube a eșuat.");
                }
                const candidates = Array.isArray(ytData.results) ? ytData.results : [];
                if (pianoLoader) pianoLoader.style.display = "none";
                if (!rrfModalResults) return;
                rrfModalResults.innerHTML = "";

                if (candidates.length === 0) {
                    rrfModalResults.innerHTML = `<p class="rrf-modal-status">Nu s-au găsit rezultate YouTube.</p>`;
                    return;
                }

                for (const item of candidates) {
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "rrf-result-item";

                    if (item.thumbnail) {
                        const img = document.createElement("img");
                        img.src = item.thumbnail;
                        img.alt = item.title || "";
                        img.className = "yt-result-thumb";
                        btn.appendChild(img);
                    }

                    const info = document.createElement("div");
                    info.className = "yt-result-info";

                    const tSpan = document.createElement("span");
                    tSpan.className = "rrf-result-title";
                    tSpan.textContent = item.title || item.url;
                    info.appendChild(tSpan);

                    const metaParts = [item.channel, item.duration].filter(Boolean);
                    if (metaParts.length > 0) {
                        const metaSpan = document.createElement("span");
                        metaSpan.className = "yt-result-meta";
                        metaSpan.textContent = metaParts.join(" • ");
                        info.appendChild(metaSpan);
                    }

                    btn.appendChild(info);
                    btn.addEventListener("click", async () => {
                        if (songLinkInput) songLinkInput.value = item.url;
                        await analyzeYoutubeWithMir(title, artist, item.url);
                    });
                    rrfModalResults.appendChild(btn);
                }
            } catch (err) {
                console.error(err);
                if (pianoLoader) pianoLoader.style.display = "none";
                if (rrfModalResults) {
                    rrfModalResults.innerHTML = `<p class="rrf-modal-status">Eroare: ${err.message}</p>`;
                }
                if (formStatus) formStatus.textContent = `Eroare: ${err.message}`;
            } finally {
                autoFillBtn.disabled = false;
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
        /// Ruleaza sau pune pauza la click pe titlul piesei
        const songTitles = root.querySelectorAll('h2[data-youtube]');
        songTitles.forEach(title => {
            const titleRow = title.closest('.Title') || title;
            titleRow.setAttribute('role', 'button');
            titleRow.setAttribute('tabindex', '0');
            titleRow.setAttribute('title', 'Click pentru a reda / pune pauză direct aici');
            const togglePlay = () => {
                const youtubeUrl = title.getAttribute('data-youtube');
                if (youtubeUrl) {
                    playYouTubeVideo(title, youtubeUrl);
                }
            };
            titleRow.addEventListener('click', togglePlay);
            titleRow.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    togglePlay();
                }
            });
        });
    }

    function renderSongsFromDb(songs, container, { listId = null } = {}) {
        container.innerHTML = "";
        if (!Array.isArray(songs) || songs.length === 0) {
            const emptyMsg = document.createElement("p");
            emptyMsg.textContent = listId
                ? "Această listă nu conține nicio cântare încă."
                : "Nu s-au găsit cântări.";
            container.appendChild(emptyMsg);
            return;
        }

        for (const song of songs) {
            const sectionEl = document.createElement("section");

            const titleDiv = document.createElement("div");
            titleDiv.className = "Title";

            const strongEl = document.createElement("strong");
            strongEl.className = "SongKey";
            strongEl.textContent = song.key || "";
            titleDiv.appendChild(strongEl);

            const h2El = document.createElement("h2");
            if (song.youtubeUrl) {
                h2El.setAttribute("data-youtube", song.youtubeUrl);
            }
            h2El.textContent = song.title || "";
            titleDiv.appendChild(h2El);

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

    function populateListsDropdowns(selectedListId = null) {
        const dropdowns = [myListsDropdown, existingListSelect].filter(Boolean);
        for (const sel of dropdowns) {
            sel.innerHTML = "";
            if (sel === myListsDropdown) {
                const htmlPlaceholder = sel.querySelector('option[value=""]')?.textContent?.trim();
                const placeholderText = sel.dataset.placeholder || htmlPlaceholder || sel.getAttribute("aria-label") || "Toate cantarile publice";
                sel.dataset.placeholder = placeholderText;
                const placeholderOpt = document.createElement("option");
                placeholderOpt.value = "";
                placeholderOpt.textContent = placeholderText;
                sel.appendChild(placeholderOpt);
            } else if (userLists.length === 0) {
                const opt = document.createElement("option");
                opt.value = "";
                opt.textContent = "Nicio listă creată încă";
                sel.appendChild(opt);
            }
            for (const list of userLists) {
                const opt = document.createElement("option");
                opt.value = list.id;
                opt.textContent = `${list.name} (${(list.songs || []).length})`;
                if (selectedListId && list.id === selectedListId) {
                    opt.selected = true;
                }
                sel.appendChild(opt);
            }
        }
        if (myListsDropdown) {
            myListsDropdown.disabled = false;
            myListsDropdown.style.display = "block";
        }
    }

    function syncListActionControls(activeList = null) {
        const inLists = currentView === "lists";
        if (deleteListBtn) {
            deleteListBtn.style.display = inLists && activeList ? "block" : "none";
        }
        const songs = activeList && Array.isArray(activeList.songs) ? activeList.songs : [];
        if (listSongSelect) {
            listSongSelect.innerHTML = "";
            for (const s of songs) {
                const opt = document.createElement("option");
                opt.value = s.id;
                opt.textContent = s.title || "Fără titlu";
                listSongSelect.appendChild(opt);
            }
            listSongSelect.style.display = inLists && songs.length > 0 ? "block" : "none";
        }
        if (deleteListSongBtn) {
            deleteListSongBtn.style.display = inLists && songs.length > 0 ? "block" : "none";
        }
        if (searchModeToggleBtn) {
            if (inLists) {
                searchMode = "exact";
                if (typeof updateSearchModeUi === "function") updateSearchModeUi();
                searchModeToggleBtn.style.display = "none";
            } else {
                searchModeToggleBtn.style.display = "block";
            }
        }
    }

    function showHomeSongs() {
        currentView = "home";
        if (myListsPanel) myListsPanel.style.display = "none";
        if (chordsContainer) chordsContainer.style.display = "flex";
        syncListActionControls(null);
    }

    function restoreHomeSongs() {
        showHomeSongs();
        if (chordsContainer && initialChordsHtml) {
            chordsContainer.innerHTML = initialChordsHtml;
            bindSongEvents(chordsContainer);
        }
    }

    async function loadHomeSongs() {
        showHomeSongs();
        if (!chordsContainer) return;
        try {
            const url = IS_STATIC_HOST ? "./songs.json" : `${API_ORIGIN}/api/songs`;
            const res = await fetch(url);
            const songs = res.ok ? await res.json() : null;
            if (Array.isArray(songs) && songs.length > 0) {
                renderSongsFromDb(songs, chordsContainer);
                bindSongEvents(chordsContainer);
            }
        } catch {
            /// Cantarile statice din index.html raman afisate
        }
    }

    function renderSelectedListPanel(listId) {
        if (!myListsPanel) return;
        currentView = "lists";
        if (chordsContainer) chordsContainer.style.display = "none";
        myListsPanel.style.display = "flex";
        myListsPanel.innerHTML = "";

        const activeList = userLists.find((l) => l.id === listId) || userLists[0] || null;
        syncListActionControls(activeList);

        if (!activeList) {
            const msg = document.createElement("p");
            msg.textContent = "Nu ai nicio listă încă. Creează una din formular!";
            myListsPanel.appendChild(msg);
            return;
        }

        renderSongsFromDb(activeList.songs || [], myListsPanel, { listId: activeList.id });
        bindSongEvents(myListsPanel);
    }

    async function loadUserLists(selectedListId = null) {
        if (IS_STATIC_HOST) {
            if (!staticCurrentGoogleSub) {
                userLists = [];
                populateListsDropdowns();
                return;
            }
            try {
                const { db, fsMod } = await getFirebaseClients();
                const listsRef = fsMod.collection(db, "users", String(staticCurrentGoogleSub), "lists");
                const listsSnap = await fsMod.getDocs(listsRef);
                const lists = [];
                for (const listDoc of listsSnap.docs) {
                    const listData = listDoc.data() || {};
                    const songsRef = fsMod.collection(listDoc.ref, "songs");
                    const songsSnap = await fsMod.getDocs(fsMod.query(songsRef, fsMod.orderBy("createdAt", "asc")));
                    const songs = songsSnap.docs.map((sDoc) => ({ id: sDoc.id, ...sDoc.data() }));
                    lists.push({
                        id: listDoc.id,
                        name: listData.name || "Listă fără nume",
                        createdAt: listData.createdAt || null,
                        songs
                    });
                }
                lists.sort((a, b) => String(a.name).localeCompare(String(b.name), "ro"));
                userLists = lists;
                populateListsDropdowns(selectedListId);
            } catch (err) {
                console.error("Failed to load user lists from Firestore:", err);
            }
            return;
        }
        const token = getAuthToken();
        if (!token) {
            userLists = [];
            populateListsDropdowns();
            return;
        }
        try {
            const res = await fetch(`${API_ORIGIN}/api/user/lists`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) return;
            userLists = await res.json();
            populateListsDropdowns(selectedListId);
        } catch (err) {
            console.error("Failed to load user lists:", err);
        }
    }

    function updateAuthUi(user) {
        if (user) {
            if (googleAuthWrap) googleAuthWrap.style.display = "none";
            if (logoutBtn) {
                const displayName = user.name || user.email || "";
                logoutBtn.textContent = displayName ? `Ieși din contul ${displayName}` : "Ieși din cont";
                logoutBtn.style.display = "block";
            }
            if (listsNavGroup) listsNavGroup.style.display = "flex";
            if (myListsDropdown) {
                myListsDropdown.innerHTML = '<option value="">Se încarcă listele...</option>';
                myListsDropdown.disabled = true;
                myListsDropdown.style.display = "block";
            }
            loadUserLists();
        } else {
            if (googleAuthWrap) googleAuthWrap.style.display = "inline-flex";
            if (logoutBtn) {
                logoutBtn.title = "";
                logoutBtn.style.display = "none";
            }
            if (listsNavGroup) listsNavGroup.style.display = "none";
            userLists = [];
            populateListsDropdowns();
            showHomeSongs();
        }
    }

    function renderGoogleFallbackButton(googleClientId) {
        if (!googleBtnContainer || googleBtnContainer.querySelector(".g_id_signin, iframe")) return;
        googleBtnContainer.innerHTML = "";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "googleFallbackBtn";
        btn.setAttribute("aria-label", "Autentifică-te cu Google");
        btn.style.width = "100%";
        btn.style.height = "100%";
        btn.addEventListener("click", () => {
            if (window.google?.accounts?.id && googleClientId) {
                window.google.accounts.id.prompt();
            } else if (formStatus) {
                formStatus.textContent = "Scriptul Google Sign-In nu s-a putut încărca (verifică conexiunea sau ad-blocker-ul).";
            }
        });
        googleBtnContainer.appendChild(btn);
    }

    async function initGoogleAuth() {
        let googleClientId = null;

        if (IS_STATIC_HOST) {
            googleClientId = PUBLIC_GOOGLE_CLIENT_ID;
            try {
                const { auth, authMod } = await getFirebaseClients();
                authMod.onAuthStateChanged(auth, (fbUser) => {
                    staticCurrentGoogleSub = getStaticGoogleSub(fbUser);
                    if (fbUser) {
                        updateAuthUi({
                            name: fbUser.displayName || "",
                            email: fbUser.email || ""
                        });
                    } else {
                        updateAuthUi(null);
                    }
                });
            } catch (err) {
                console.error("Firebase init failed:", err);
                updateAuthUi(null);
            }
        } else {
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
                googleClientId = cfg.googleClientId || null;
            } catch {
                googleClientId = null;
            }
        }

        renderGoogleFallbackButton(googleClientId);

        if (!googleClientId || !googleBtnContainer) return;

        let attempts = 0;
        const tryInitGsi = () => {
            if (window.google?.accounts?.id) {
                window.google.accounts.id.initialize({
                    client_id: googleClientId,
                    callback: async (response) => {
                        if (IS_STATIC_HOST) {
                            try {
                                const { auth, authMod } = await getFirebaseClients();
                                const cred = authMod.GoogleAuthProvider.credential(response.credential);
                                await authMod.signInWithCredential(auth, cred);
                            } catch (err) {
                                console.error("Firebase Google login failed:", err);
                                if (formStatus) formStatus.textContent = `Eroare autentificare: ${err.message}`;
                            }
                            return;
                        }
                        const loginRes = await fetch(`${API_ORIGIN}/api/auth/google`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ idToken: response.credential })
                        });
                        if (loginRes.ok) {
                            const data = await loginRes.json();
                            setAuthToken(data.token);
                            updateAuthUi(data.user);
                            if (currentView === "home") {
                                await loadHomeSongs();
                            }
                        }
                    }
                });
                googleBtnContainer.innerHTML = "";
                window.google.accounts.id.renderButton(googleBtnContainer, {
                    theme: "outline",
                    size: "large",
                    text: "signin_with"
                });
                return;
            }
            attempts += 1;
            if (attempts < 40) {
                setTimeout(tryInitGsi, 250);
            }
        };
        tryInitGsi();
    }

    if (logoutBtn) {
        logoutBtn.addEventListener("click", async () => {
            if (IS_STATIC_HOST) {
                try {
                    const { auth, authMod } = await getFirebaseClients();
                    await authMod.signOut(auth);
                } catch (err) {
                    console.error("Firebase signOut failed:", err);
                }
                staticCurrentGoogleSub = null;
                updateAuthUi(null);
                await loadHomeSongs();
                return;
            }
            setAuthToken(null);
            updateAuthUi(null);
            await loadHomeSongs();
        });
    }

    if (myListsDropdown) {
        myListsDropdown.addEventListener("change", () => {
            if (!myListsDropdown.value) {
                showHomeSongs();
                return;
            }
            renderSelectedListPanel(myListsDropdown.value);
        });
    }

    if (deleteListBtn) {
        deleteListBtn.addEventListener("click", async () => {
            const listId = myListsDropdown ? myListsDropdown.value : "";
            if (!listId) return;
            if (!IS_STATIC_HOST && !getAuthToken()) return;
            if (IS_STATIC_HOST && !staticCurrentGoogleSub) return;
            if (typeof setNavMenuOpen === "function") setNavMenuOpen(false);
            deleteListBtn.disabled = true;
            openRrfModalLoading("Se șterge lista...", "Ștergere listă");
            try {
                if (IS_STATIC_HOST) {
                    const { db, fsMod } = await getFirebaseClients();
                    const listRef = fsMod.doc(db, "users", String(staticCurrentGoogleSub), "lists", String(listId));
                    const songsSnap = await fsMod.getDocs(fsMod.collection(listRef, "songs"));
                    await Promise.all(songsSnap.docs.map((d) => fsMod.deleteDoc(d.ref)));
                    await fsMod.deleteDoc(listRef);
                } else {
                    const token = getAuthToken();
                    const res = await fetch(`${API_ORIGIN}/api/user/lists/${encodeURIComponent(listId)}`, {
                        method: "DELETE",
                        headers: { Authorization: `Bearer ${token}` }
                    });
                    if (!res.ok) {
                        const data = await res.json().catch(() => ({}));
                        throw new Error(data.error || "Ștergerea listei a eșuat.");
                    }
                }
                await loadUserLists();
                if (userLists.length === 0) {
                    showHomeSongs();
                } else {
                    renderSelectedListPanel(userLists[0].id);
                }
                closeRrfModal();
            } catch (err) {
                console.error(err);
                if (pianoLoader) pianoLoader.style.display = "none";
                if (rrfModalResults) {
                    rrfModalResults.innerHTML = `<p class="rrf-modal-status">Eroare: ${err.message}</p>`;
                }
            } finally {
                deleteListBtn.disabled = false;
            }
        });
    }

    if (deleteListSongBtn) {
        deleteListSongBtn.addEventListener("click", async () => {
            const listId = myListsDropdown ? myListsDropdown.value : "";
            const songId = listSongSelect ? listSongSelect.value : "";
            if (!listId || !songId) return;
            if (!IS_STATIC_HOST && !getAuthToken()) return;
            if (IS_STATIC_HOST && !staticCurrentGoogleSub) return;
            if (typeof setNavMenuOpen === "function") setNavMenuOpen(false);
            deleteListSongBtn.disabled = true;
            openRrfModalLoading("Se șterge cântarea din listă...", "Ștergere cântare");
            try {
                if (IS_STATIC_HOST) {
                    const { db, fsMod } = await getFirebaseClients();
                    const songRef = fsMod.doc(db, "users", String(staticCurrentGoogleSub), "lists", String(listId), "songs", String(songId));
                    await fsMod.deleteDoc(songRef);
                } else {
                    const token = getAuthToken();
                    const res = await fetch(`${API_ORIGIN}/api/user/lists/${encodeURIComponent(listId)}/songs/${encodeURIComponent(songId)}`, {
                        method: "DELETE",
                        headers: { Authorization: `Bearer ${token}` }
                    });
                    if (!res.ok) {
                        const data = await res.json().catch(() => ({}));
                        throw new Error(data.error || "Ștergerea cântării a eșuat.");
                    }
                }
                await loadUserLists(listId);
                renderSelectedListPanel(listId);
                closeRrfModal();
            } catch (err) {
                console.error(err);
                if (pianoLoader) pianoLoader.style.display = "none";
                if (rrfModalResults) {
                    rrfModalResults.innerHTML = `<p class="rrf-modal-status">Eroare: ${err.message}</p>`;
                }
            } finally {
                deleteListSongBtn.disabled = false;
            }
        });
    }

    function syncDestinationFields() {
        const dest = songDestinationInput ? songDestinationInput.value : "public";
        if (existingListGroup) existingListGroup.style.display = dest === "existing-list" ? "block" : "none";
        if (newListGroup) newListGroup.style.display = dest === "new-list" ? "block" : "none";
    }

    if (songDestinationInput) {
        songDestinationInput.addEventListener("change", syncDestinationFields);
        syncDestinationFields();
    }

    if (addSongForm) {
        addSongForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const isAuthed = IS_STATIC_HOST ? Boolean(staticCurrentGoogleSub) : Boolean(getAuthToken());
            if (!isAuthed) {
                if (formStatus) formStatus.textContent = "Autentifică-te cu Google pentru a salva cântarea.";
                return;
            }
            const title = songTitleInput ? songTitleInput.value.trim() : "";
            if (!title) return;

            const dest = songDestinationInput ? songDestinationInput.value : "public";
            if (IS_STATIC_HOST && dest === "public") {
                const msg = "Publicarea cântărilor publice este disponibilă pe localhost:3000; poți salva în listele tale personale!";
                if (formStatus) formStatus.textContent = msg;
                openRrfModalLoading("", "Salvare cântare");
                if (pianoLoader) pianoLoader.style.display = "none";
                if (rrfModalResults) rrfModalResults.innerHTML = `<p class="rrf-modal-status">${msg}</p>`;
                return;
            }

            const token = getAuthToken();
            const songPayload = {
                title,
                artist: songArtistInput ? songArtistInput.value.trim() : "",
                key: songKeyInput ? songKeyInput.value.trim() : "",
                youtubeUrl: songLinkInput ? songLinkInput.value.trim() : "",
                sections: parseChordsTextarea(songChordsInput ? songChordsInput.value : ""),
                lyrics: songLyricsInput ? songLyricsInput.value.trim() : ""
            };

            if (formStatus) formStatus.textContent = "Se salvează...";
            openRrfModalLoading(
                dest === "public"
                    ? "Se salvează cântarea în Azure Cosmos DB (OWL 2 + vectori)..."
                    : "Se salvează cântarea în lista ta (Firebase)...",
                "Salvare cântare"
            );
            try {
                if (dest === "public") {
                    const res = await fetch(`${API_ORIGIN}/api/public/songs`, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${token}`
                        },
                        body: JSON.stringify(songPayload)
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || "Eroare la publicare");
                    if (formStatus) formStatus.textContent = "Publicat pe pagina principală & în Azure Cosmos DB (RRF)!";
                    addSongForm.reset();
                    syncDestinationFields();
                    await loadHomeSongs();
                    closeRrfModal();
                    return;
                }

                let targetListId = existingListSelect ? existingListSelect.value : "";
                if (IS_STATIC_HOST) {
                    const { db, fsMod } = await getFirebaseClients();
                    const listsRef = fsMod.collection(db, "users", String(staticCurrentGoogleSub), "lists");
                    if (dest === "new-list") {
                        const listName = newListNameInput ? newListNameInput.value.trim() : "";
                        if (!listName) throw new Error("Introdu numele listei noi.");
                        const newListRef = await fsMod.addDoc(listsRef, {
                            name: listName,
                            createdAt: new Date().toISOString()
                        });
                        targetListId = newListRef.id;
                    }
                    if (!targetListId) {
                        throw new Error("Selectează o listă sau creează una nouă.");
                    }
                    const songsRef = fsMod.collection(db, "users", String(staticCurrentGoogleSub), "lists", String(targetListId), "songs");
                    const newYtId = getYouTubeId(songPayload.youtubeUrl);
                    let existingRef = null;
                    if (newYtId) {
                        const snap = await fsMod.getDocs(songsRef);
                        const match = snap.docs.find((d) => getYouTubeId((d.data() || {}).youtubeUrl) === newYtId);
                        if (match) existingRef = match.ref;
                    }
                    if (existingRef) {
                        await fsMod.setDoc(existingRef, {
                            ...songPayload,
                            updatedAt: new Date().toISOString()
                        }, { merge: true });
                    } else {
                        await fsMod.addDoc(songsRef, {
                            ...songPayload,
                            createdAt: new Date().toISOString()
                        });
                    }
                } else {
                    if (dest === "new-list") {
                        const listName = newListNameInput ? newListNameInput.value.trim() : "";
                        if (!listName) throw new Error("Introdu numele listei noi.");
                        const listRes = await fetch(`${API_ORIGIN}/api/user/lists`, {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json",
                                Authorization: `Bearer ${token}`
                            },
                            body: JSON.stringify({ name: listName })
                        });
                        const listData = await listRes.json();
                        if (!listRes.ok) throw new Error(listData.error || "Eroare la crearea listei");
                        targetListId = listData.id;
                    }

                    if (!targetListId) {
                        throw new Error("Selectează o listă sau creează una nouă.");
                    }

                    const addRes = await fetch(`${API_ORIGIN}/api/user/lists/${encodeURIComponent(targetListId)}/songs`, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: `Bearer ${token}`
                        },
                        body: JSON.stringify(songPayload)
                    });
                    const addData = await addRes.json();
                    if (!addRes.ok) throw new Error(addData.error || "Eroare la salvarea în listă");
                }

                if (formStatus) formStatus.textContent = "Cântarea a fost adăugată în lista ta (Firebase)!";
                addSongForm.reset();
                syncDestinationFields();
                await loadUserLists(targetListId);
                renderSelectedListPanel(targetListId);
                closeRrfModal();
            } catch (err) {
                if (pianoLoader) pianoLoader.style.display = "none";
                if (rrfModalResults) {
                    rrfModalResults.innerHTML = `<p class="rrf-modal-status">Eroare la salvare: ${err.message}</p>`;
                }
                if (formStatus) formStatus.textContent = err.message;
            }
        });
    }

    const searchInput = document.getElementById('searchInput');
    const rrfModal = document.getElementById("rrfModal");
    const rrfModalTitle = document.getElementById("rrfModalTitle");
    const rrfModalClose = document.getElementById("rrfModalClose");
    const pianoLoader = document.getElementById("pianoLoader");
    const rrfModalStatus = document.getElementById("rrfModalStatus");
    const rrfModalResults = document.getElementById("rrfModalResults");

    function closeRrfModal() {
        if (rrfModal) rrfModal.style.display = "none";
    }

    function openRrfModalLoading(statusText = "Se caută aproximativ (RRF în Azure Cosmos DB)...", titleText = "Căutare aproximativă (RRF)") {
        if (!rrfModal) return;
        if (rrfModalTitle) rrfModalTitle.textContent = titleText;
        if (rrfModalStatus) rrfModalStatus.textContent = statusText;
        if (pianoLoader) pianoLoader.style.display = "flex";
        if (rrfModalResults) rrfModalResults.innerHTML = "";
        rrfModal.style.display = "flex";
    }

    if (rrfModalClose) {
        rrfModalClose.addEventListener("click", closeRrfModal);
    }
    if (rrfModal) {
        rrfModal.addEventListener("click", (e) => {
            if (e.target === rrfModal) closeRrfModal();
        });
    }
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && rrfModal && rrfModal.style.display !== "none") {
            closeRrfModal();
        }
    });

    function jumpToSongFromModal(song) {
        closeRrfModal();
        if (searchInput) searchInput.value = "";
        showHomeSongs();
        const titleLower = String(song.title || "").trim().toLowerCase();
        const h2List = document.querySelectorAll("#chords h2");
        let matched = null;
        for (const h2 of h2List) {
            if (h2.textContent.trim().toLowerCase() === titleLower) {
                matched = h2;
                break;
            }
        }
        if (matched) {
            const sec = matched.closest("section");
            if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
            const ytUrl = matched.getAttribute("data-youtube") || song.youtubeUrl;
            if (ytUrl) {
                playYouTubeVideo(matched, ytUrl);
            }
            return;
        }
        if (chordsContainer) {
            renderSongsFromDb([song], chordsContainer);
            bindSongEvents(chordsContainer);
            const firstH2 = chordsContainer.querySelector("h2");
            if (firstH2) {
                const ytUrl = firstH2.getAttribute("data-youtube") || song.youtubeUrl;
                if (ytUrl) playYouTubeVideo(firstH2, ytUrl);
            }
            chordsContainer.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    async function runRrfSearch(q) {
        const cleaned = String(q || "").trim();
        if (!cleaned) {
            closeRrfModal();
            return;
        }
        if (IS_STATIC_HOST) {
            openRrfModalLoading("", `Căutare RRF: „${cleaned}”`);
            if (pianoLoader) pianoLoader.style.display = "none";
            if (rrfModalResults) {
                rrfModalResults.innerHTML = `<p class="rrf-modal-status">Căutarea aproximativă RRF nu poate fi folosită încă aici (folosește căutarea exactă sau localhost:3000).</p>`;
            }
            return;
        }
        openRrfModalLoading("Se caută aproximativ (RRF în Azure Cosmos DB)...", `Căutare RRF: „${cleaned}”`);
        try {
            const res = await fetch(`${API_ORIGIN}/api/search?q=${encodeURIComponent(cleaned)}&limit=10`);
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || "Căutarea RRF a eșuat.");
            }
            const songResults = (data.results || []).filter((r) => r.tip === "cantec");
            if (pianoLoader) pianoLoader.style.display = "none";
            if (!rrfModalResults) return;
            rrfModalResults.innerHTML = "";

            if (songResults.length === 0) {
                const empty = document.createElement("p");
                empty.className = "rrf-modal-status";
                empty.textContent = "Nu s-au găsit cântări potrivite.";
                rrfModalResults.appendChild(empty);
                return;
            }

            for (const song of songResults) {
                const itemBtn = document.createElement("button");
                itemBtn.type = "button";
                itemBtn.className = "rrf-result-item";

                const keySpan = document.createElement("span");
                keySpan.className = "rrf-result-key";
                keySpan.textContent = song.key || "-";
                itemBtn.appendChild(keySpan);

                const titleSpan = document.createElement("span");
                titleSpan.className = "rrf-result-title";
                titleSpan.textContent = song.title || "Fără titlu";
                itemBtn.appendChild(titleSpan);

                itemBtn.addEventListener("click", () => jumpToSongFromModal(song));
                rrfModalResults.appendChild(itemBtn);
            }
        } catch (err) {
            console.error("RRF search failed:", err);
            if (pianoLoader) pianoLoader.style.display = "none";
            if (rrfModalResults) {
                rrfModalResults.innerHTML = `<p class="rrf-modal-status">Eroare la căutarea RRF: ${err.message}</p>`;
            }
        }
    }

    function updateSearchModeUi() {
        if (searchModeToggleBtn) {
            searchModeToggleBtn.textContent = searchMode === "exact"
                ? "Activează căutarea aproximativă"
                : "Activează căutarea exactă";
        }
        if (searchInput) {
            searchInput.placeholder = searchMode === "exact"
                ? "Cauta exact cantarea dupa titlu..."
                : "Cauta aproximativ (RRF Cosmos DB: tema, versuri, tonalitate) + Enter...";
        }
    }

    if (searchModeToggleBtn) {
        searchModeToggleBtn.addEventListener("click", () => {
            searchMode = searchMode === "exact" ? "approx" : "exact";
            updateSearchModeUi();
            if (searchMode === "exact") {
                restoreHomeSongs();
            } else if (searchInput && searchInput.value.trim()) {
                runRrfSearch(searchInput.value.trim());
            }
        });
        updateSearchModeUi();
    }

    bindSongEvents(document);
    loadHomeSongs();
    initGoogleAuth();

    /// Cautare exacta (default, local) vs. aproximativa (RRF Cosmos DB)
    let rrfDebounceTimer = null;
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            if (searchMode === "exact") {
                searchTheSong();
                return;
            }
            clearTimeout(rrfDebounceTimer);
            const q = searchInput.value.trim();
            if (!q) {
                restoreHomeSongs();
                return;
            }
            if (q.length >= 3) {
                rrfDebounceTimer = setTimeout(() => {
                    runRrfSearch(q);
                }, 700);
            }
        });
        searchInput.addEventListener('keydown', (event) => {
            if (searchMode === "approx") {
                if (event.key === "Enter") {
                    event.preventDefault();
                    clearTimeout(rrfDebounceTimer);
                    runRrfSearch(searchInput.value);
                }
                return;
            }
            playTheSong(event);
        });
    }

    /// Hamburger menu in navbar (reparenteaza .HeroActions cand se deschide)
    const navMenuBtn = document.getElementById("navMenuBtn");
    const navMenuDrawer = document.getElementById("navMenuDrawer");
    const heroRight = document.querySelector(".HeroRight");
    const heroActions = document.querySelector(".HeroActions");

    function setNavMenuOpen(isOpen) {
        if (!navMenuBtn || !navMenuDrawer) return;
        navMenuBtn.setAttribute("aria-expanded", String(isOpen));
        navMenuDrawer.hidden = !isOpen;
        if (heroActions) {
            if (isOpen) {
                navMenuDrawer.appendChild(heroActions);
            } else if (heroRight) {
                heroRight.appendChild(heroActions);
            }
        }
    }

    if (navMenuBtn && navMenuDrawer) {
        navMenuBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const isOpen = navMenuBtn.getAttribute("aria-expanded") === "true";
            setNavMenuOpen(!isOpen);
        });

        document.addEventListener("click", (e) => {
            if (navMenuDrawer.hidden) return;
            if (!navMenuDrawer.contains(e.target) && !navMenuBtn.contains(e.target)) {
                setNavMenuOpen(false);
            }
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !navMenuDrawer.hidden) {
                setNavMenuOpen(false);
            }
        });
    }
});
