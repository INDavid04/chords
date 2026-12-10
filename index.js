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

document.addEventListener('DOMContentLoaded', function() {
    /// Completeaza automat formularul de adaugare piesa
    const songTitleInput = document.getElementById("songTitle")
    const songArtistInput = document.getElementById("songArtist")
    const songKeyInput = document.getElementById("songKey")
    const songLinkInput = document.getElementById("songLink")
    const autoFillBtn = document.getElementById("autoFillBtn")
    if (songTitleInput && songKeyInput && autoFillBtn) {
        const api_url = "http://localhost:3000"
            autoFillBtn.addEventListener("click", async() => {
            const title = songTitleInput.value.trim()
            const artist = songArtistInput ? songArtistInput.value.trim() : ""
            if (!title) {
                songKeyInput.focus()
                songKeyInput.placeholder = "Scrie intati titlul piesei!"
                return
            }
            const originalBtnText = autoFillBtn.textContent
            autoFillBtn.disabled = true
            autoFillBtn.textContent = "Se cauta..."
            songKeyInput.value = ""
            if (songLinkInput) {
                songLinkInput.value = ""
            }
            try {
                const response = await fetch(`${api_url}/api/auto-complete`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, artist })
                })
                const data = await response.json()
                if (!response.ok) {
                    throw new Error(data.error)
                }
                songKeyInput.value = data.majorKey || ""
                if (songLinkInput && data.youtubeUrl) {
                    const validId = typeof getYouTubeId === "function" ? getYouTubeId(data.youtubeUrl) : true
                    songLinkInput.value = validId ? data.youtubeUrl : ""
                }
            } catch (err) {
                console.error(err)
                songKeyInput.placeholder = "Eroare la preluarea gamei"
            } finally {
                autoFillBtn.disabled = false
                autoFillBtn.textContent = originalBtnText
            }
        })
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

    function renderSongsFromDb(songs, container) {
        container.innerHTML = "";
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

    bindSongEvents(document);

    const chordsContainer = document.getElementById("chords");
    if (chordsContainer) {
        fetch("http://localhost:3000/api/songs")
            .then((res) => (res.ok ? res.json() : null))
            .then((songs) => {
                if (Array.isArray(songs) && songs.length > 0) {
                    renderSongsFromDb(songs, chordsContainer);
                    bindSongEvents(chordsContainer);
                }
            })
            .catch(() => {
                /// Cantarile statice din index.html
            });
    }

    /// Muta piesa sus, ruleaza in fundal piesa si goleste bara de cautare la enter
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
        searchInput.addEventListener('input', searchTheSong);
        searchInput.addEventListener('keydown', playTheSong);
    }
});
