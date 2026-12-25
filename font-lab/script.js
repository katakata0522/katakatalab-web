/* ==========================================================================
   Katakata Font-Lab - Interactive Typography Simulator & Tools (v4.0.0)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    // --- 1. Dark Mode System ---
    const isEnglish = document.documentElement?.lang === 'en';
    const message = (ja, en) => isEnglish ? en : ja;
    const darkModeToggle = document.getElementById('dark-mode-toggle');
    const darkIcon = darkModeToggle ? darkModeToggle.querySelector('.material-symbols-rounded') : null;

    const updateDarkModeUI = (isDark) => {
        document.body.classList.toggle('dark-mode', isDark);
        if (darkModeToggle) {
            darkModeToggle.setAttribute('aria-label', isDark
                ? message('ライトモードに切り替える', 'Switch to light mode')
                : message('ダークモードに切り替える', 'Switch to dark mode'));
        }
        if (!darkIcon) return;
        darkIcon.textContent = isDark ? 'light_mode' : 'dark_mode';
        darkIcon.style.color = isDark ? '#f59e0b' : '';
    };

    let savedDark = null;
    try { savedDark = localStorage.getItem('fontlab-dark-mode'); } catch (e) {}
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    let isDarkMode = savedDark === 'true' || (savedDark === null && systemDark);
    updateDarkModeUI(isDarkMode);

    if (darkModeToggle) {
        darkModeToggle.addEventListener('click', () => {
            isDarkMode = !isDarkMode;
            try {
                localStorage.setItem('fontlab-dark-mode', isDarkMode);
                localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
            } catch (e) {}
            updateDarkModeUI(isDarkMode);
        });
    }

    // --- 2. Device View Simulator ---
    const desktopBtn = document.getElementById('btn-desktop');
    const mobileBtn = document.getElementById('btn-mobile');
    const previewContainer = document.getElementById('preview-container');

    if (desktopBtn && mobileBtn && previewContainer) {
        desktopBtn.addEventListener('click', () => {
            desktopBtn.setAttribute('aria-pressed', 'true');
            mobileBtn.setAttribute('aria-pressed', 'false');
            desktopBtn.classList.add('active');
            mobileBtn.classList.remove('active');
            previewContainer.classList.remove('mobile-mode');
        });

        mobileBtn.addEventListener('click', () => {
            desktopBtn.setAttribute('aria-pressed', 'false');
            mobileBtn.setAttribute('aria-pressed', 'true');
            mobileBtn.classList.add('active');
            desktopBtn.classList.remove('active');
            previewContainer.classList.add('mobile-mode');
        });
    }

    // --- 3. On-Demand Dynamic Font Lazy Loading System ---
    const FONTS = {
        "'Zen Maru Gothic', sans-serif": {
            query: 'Zen+Maru+Gothic:wght@400;500;700;900',
            weights: ['400', '500', '700', '900'],
            author: 'Yoshimichi Ohira',
            page: 'https://fonts.google.com/specimen/Zen+Maru+Gothic',
            preload: true
        },
        "'M PLUS Rounded 1c', sans-serif": {
            query: 'M+PLUS+Rounded+1c:wght@500;700;900',
            weights: ['500', '700', '900'],
            author: 'Coji Morishita / M+ Fonts Project',
            page: 'https://fonts.google.com/specimen/M+PLUS+Rounded+1c'
        },
        "'Noto Sans JP', sans-serif": {
            query: 'Noto+Sans+JP:wght@400;500;700;900',
            weights: ['400', '500', '700', '900'],
            author: 'Google / Adobe',
            page: 'https://fonts.google.com/specimen/Noto+Sans+JP'
        },
        "'Kiwi Maru', serif": {
            query: 'Kiwi+Maru:wght@300;400;500',
            weights: ['300', '400', '500'],
            author: 'Hiroki-Chan',
            page: 'https://fonts.google.com/specimen/Kiwi+Maru'
        },
        "'Yomogi', cursive": {
            query: 'Yomogi',
            weights: ['400'],
            author: 'Satsuyako',
            page: 'https://fonts.google.com/specimen/Yomogi'
        },
        "'Dela Gothic One', sans-serif": {
            query: 'Dela+Gothic+One',
            weights: ['400'],
            author: 'artakana',
            page: 'https://fonts.google.com/specimen/Dela+Gothic+One'
        },
        "'Hachi Maru Pop', cursive": {
            query: 'Hachi+Maru+Pop',
            weights: ['400'],
            author: 'Nonty',
            page: 'https://fonts.google.com/specimen/Hachi+Maru+Pop'
        }
    };

    const fontUrlMap = Object.fromEntries(
        Object.entries(FONTS).filter(([, meta]) => !meta.preload).map(([family, meta]) => [family, meta.query])
    );

    const loadedFonts = new Set(Object.entries(FONTS).filter(([, meta]) => meta.preload).map(([family]) => family));

    // Cache pending font promises to prevent duplicate stylesheet element injection
    const pendingFonts = {};

    const loadFontOnDemand = (fontFamily) => {
        if (loadedFonts.has(fontFamily)) return Promise.resolve();
        if (pendingFonts[fontFamily]) return pendingFonts[fontFamily];

        const promise = new Promise((resolve, reject) => {
            const fontQuery = FONTS[fontFamily] && !FONTS[fontFamily].preload
                ? FONTS[fontFamily].query
                : fontUrlMap[fontFamily];
            if (!fontQuery) {
                resolve();
                return;
            }
            const linkUrl = `https://fonts.googleapis.com/css2?family=${fontQuery}&display=swap`;

            // Create and append link tag dynamically
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = linkUrl;
            link.onload = () => {
                loadedFonts.add(fontFamily);
                delete pendingFonts[fontFamily];
                resolve();
            };
            link.onerror = () => {
                console.error(`Failed to load font: ${fontFamily}`);
                delete pendingFonts[fontFamily];
                link.remove();
                reject(new Error(`Failed to load font: ${fontFamily}`));
            };
            document.head.appendChild(link);
        });

        pendingFonts[fontFamily] = promise;
        return promise;
    };

    // --- 4. Simulator Controls & DOM Elements ---
    const fontSelect = document.getElementById('select-font');
    const sizeSlider = document.getElementById('slider-size');
    const weightSelect = document.getElementById('select-weight');
    const spacingSlider = document.getElementById('slider-spacing');
    const heightSlider = document.getElementById('slider-height');

    const valSize = document.getElementById('val-size');
    const valSpacing = document.getElementById('val-spacing');
    const valHeight = document.getElementById('val-height');

    const previewTitle = document.getElementById('preview-title');
    const previewPara = document.getElementById('preview-paragraph');
    const previewBtn = document.getElementById('preview-button');
    const outputCss = document.getElementById('output-css');
    const outputHtml = document.getElementById('output-html');
    const copyBtn = document.getElementById('copy-css-btn');
    const fontLoadStatus = document.getElementById('font-load-status');

    // Multi-task counter to prevent race conditions during rapid select switching
    let activeLoadTaskId = 0;
    const readyFaces = new Set();
    let previewFaceTimer = null;
    let activeCopyTaskId = 0;
    const resetCopyStatus = (tab) => {
        if (!copyBtn) return;
        const activeTab = tab || document.querySelector('.code-tab-btn.active').getAttribute('data-tab');
        const label = copyBtn.querySelector('.btn-text');
        const icon = copyBtn.querySelector('.material-symbols-rounded');
        if (label) label.textContent = activeTab === 'html'
            ? message('インポートタグをコピー', 'Copy import tags')
            : message('CSSコードをコピー', 'Copy CSS code');
        if (icon) icon.textContent = 'content_copy';
    };
    
    // Cached unhighlighted raw text code strings for absolute copy fidelity
    let rawCSSCode = '';
    let rawHTMLCode = '';
    let activeHeadingFont = null;

    const PAIRING_PRESETS = {
        blog: {
            heading: "'Zen Maru Gothic', sans-serif",
            body: "'Noto Sans JP', sans-serif",
            size: '16', weight: '400', spacing: '0.03', height: '1.8',
            labelJa: '見出し: Zen Maru Gothic / 本文: Noto Sans JP',
            labelEn: 'Heading: Zen Maru Gothic / Body: Noto Sans JP'
        },
        portfolio: {
            heading: "'Kiwi Maru', serif",
            body: "'Noto Sans JP', sans-serif",
            size: '16', weight: '400', spacing: '0.05', height: '1.9',
            labelJa: '見出し: Kiwi Maru / 本文: Noto Sans JP',
            labelEn: 'Heading: Kiwi Maru / Body: Noto Sans JP'
        },
        event: {
            heading: "'Dela Gothic One', sans-serif",
            body: "'M PLUS Rounded 1c', sans-serif",
            size: '16', weight: '500', spacing: '0.04', height: '1.7',
            labelJa: '見出し: Dela Gothic One / 本文: M PLUS Rounded 1c',
            labelEn: 'Heading: Dela Gothic One / Body: M PLUS Rounded 1c'
        },
        docs: {
            heading: "'Noto Sans JP', sans-serif",
            body: "'Noto Sans JP', sans-serif",
            size: '15', weight: '400', spacing: '0.02', height: '1.8',
            labelJa: '見出し: Noto Sans JP (700) / 本文: Noto Sans JP (400)',
            labelEn: 'Heading: Noto Sans JP (700) / Body: Noto Sans JP (400)'
        }
    };

    // Available weights per font (to dynamically filter select option)
    const updateWeightOptions = (selectedFont) => {
        const weights = (FONTS[selectedFont] && FONTS[selectedFont].weights) || ['400'];
        const currentVal = weightSelect.value;
        
        weightSelect.innerHTML = '';
        weights.forEach(w => {
            const opt = document.createElement('option');
            opt.value = w;
            opt.textContent = w === '400' && weights.length === 1 ? message('Regular (400のみ)', 'Regular (400 only)') : w;
            weightSelect.appendChild(opt);
        });

        if (weights.includes(currentVal)) {
            weightSelect.value = currentVal;
        } else {
            weightSelect.value = weights.includes('700') ? '700' : weights[0];
        }
    };

    const generateCSSString = (font, size, weight, spacing, height, headingFont) => {
        const bodyRule = `.font-lab-custom {
    font-family: ${font};
    font-size: ${size}px;
    font-weight: ${weight};
    letter-spacing: ${spacing}em;
    line-height: ${height};
    font-feature-settings: "palt", "chws";
}`;
        if (!headingFont) return bodyRule;
        return `.font-lab-heading {
    font-family: ${headingFont};
    font-size: ${Math.round(size * 1.5)}px;
    font-weight: 700;
    letter-spacing: ${spacing}em;
    line-height: ${height};
}

${bodyRule}`;
    };

    const generateLicenseComment = (font) => {
        const note = FONTS[font] || {
            author: '各作者',
            page: 'https://fonts.google.com/'
        };
        return `<!-- 配布元: Google Fonts / 作者: ${note.author}
     日本語書体の多くは SIL OFL（個別の条文は Google Fonts の各ページで確認）
     改変して再配布する場合は Reserved Font Name に注意
     ${note.page} -->`;
    };

    const generateHTMLString = (font, headingFont) => {
        const licenseComment = generateLicenseComment(font);
        if (headingFont && headingFont !== font) {
            const qHeading = fontUrlMap[headingFont] || 'Zen+Maru+Gothic:wght@400;500;700;900';
            const qBody = fontUrlMap[font] || 'Noto+Sans+JP:wght@400;500;700;900';
            return `${licenseComment}
<!-- Paired Heading & Body Google Fonts -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=${qHeading}&family=${qBody}&display=swap" rel="stylesheet">`;
        }
        if (font.includes('Zen Maru Gothic')) {
            return `${licenseComment}
<!-- Zen Maru Gothic is preloaded synchronously -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@400;500;700;900&display=swap" rel="stylesheet">`;
        }
        const query = fontUrlMap[font] || "Zen+Maru+Gothic";
        return `${licenseComment}
<!-- Dynamic Lazy-Load Import Tag -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=${query}&display=swap" rel="stylesheet">`;
    };

    // --- 5. Code Highlight Tokens (Regex Based Lightweight Highlighter) ---
    // Tokenize the original text once: never re-highlight generated span attributes.
    const highlightCSS = (code) => {
        const tokens = /(\.[a-zA-Z_-][a-zA-Z0-9_-]*)(?=\s*\{)|([a-zA-Z-]+)(?=\s*:)|(:\s*)([^;}\n]+)/g;
        let result = '', offset = 0;
        for (const match of code.matchAll(tokens)) {
            result += escapeHTML(code.slice(offset, match.index));
            const [, selector, property, colon, value] = match;
            result += selector ? `<span class="hl-selector">${escapeHTML(selector)}</span>`
                : property ? `<span class="hl-property">${escapeHTML(property)}</span>`
                : `${escapeHTML(colon)}<span class="hl-value">${escapeHTML(value)}</span>`;
            offset = match.index + match[0].length;
        }
        return result + escapeHTML(code.slice(offset));
    };

    const highlightHTML = (code) => code.replace(
        /(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[a-zA-Z0-9_-]+)|([a-zA-Z0-9_-]+)(?==)|(&quot;[\s\S]*?&quot;)/g,
        (token, comment, tag, attribute, string) =>
            `<span class="${comment ? 'hl-comment' : tag ? 'hl-tag' : attribute ? 'hl-attr' : 'hl-string'}">${token}</span>`
    );

    const escapeHTML = (text) => {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    };

    // Keep validation aligned with the actual title, body and button style.
    const previewFontWeights = (weight) => ({
        title: activeHeadingFont ? '700' : (weight === '900' ? '900' : (weight === '700' ? '700' : '500')),
        button: weight === '900' ? '900' : '700'
    });

    const previewFaceRequests = (font, weight, weights) => {
        const headingFont = activeHeadingFont || font;
        const grouped = new Map();
        const add = (family, requestedWeight, element) => {
            const text = (element?.textContent || '').trim();
            if (!text) return;
            const key = JSON.stringify([family, requestedWeight]);
            const current = grouped.get(key);
            if (current) current[2] += ' ' + text;
            else grouped.set(key, [family, requestedWeight, text]);
        };
        add(font, weight, previewPara);
        add(headingFont, weights.title, previewTitle);
        add(headingFont, weights.button, previewBtn);
        return grouped.size ? [...grouped.values()] : [[font, weight, '日本語 ABC']];
    };

    const showFontLoading = () => {
        fontLoadStatus.classList.remove('success');
        fontLoadStatus.classList.add('active');
        fontLoadStatus.querySelector('.status-text').textContent = message('フォント適用中...', 'Loading font...');
        previewContainer.classList.add('loading');
    };

    const verifyPreviewFaces = (font, weight, weights = previewFontWeights(weight)) => {
        const currentTaskId = ++activeLoadTaskId;
        const requestedFaces = previewFaceRequests(font, weight, weights);
        // A new text sample can need a different subset even when the family/weight is unchanged.
        const faceKey = JSON.stringify(requestedFaces);
        // Keep only a small in-memory cache; long pasted text is not retained in cache keys.
        const cacheable = faceKey.length <= 16000;
        if (cacheable && readyFaces.has(faceKey)) {
            fontLoadStatus.classList.remove('active');
            previewContainer.classList.remove('loading');
            return;
        }
        showFontLoading();
        Promise.all(requestedFaces.map(([family, requestedWeight, sample]) => loadFontOnDemand(family).then(() => {
            if (currentTaskId !== activeLoadTaskId) return null;
            if (!document.fonts || typeof document.fonts.load !== 'function') {
                throw new Error('Font loading could not be verified');
            }
            const cleanFontName = family.split(',')[0].replace(/'/g, "");
            return document.fonts.load(requestedWeight + ' 1em "' + cleanFontName + '"', sample);
        }))).then(results => {
            if (currentTaskId !== activeLoadTaskId) return;
            if (!results.every(result => result && result.length > 0)) throw new Error('No matching font face loaded');
            if (cacheable) {
                readyFaces.add(faceKey);
                if (readyFaces.size > 16) readyFaces.delete(readyFaces.values().next().value);
            }
            fontLoadStatus.querySelector('.status-text').textContent = message('適用完了！', 'Font applied!');
            fontLoadStatus.classList.add('success');
            previewContainer.classList.remove('loading');
            window.setTimeout(() => {
                if (currentTaskId === activeLoadTaskId) fontLoadStatus.classList.remove('active');
            }, 1200);
        }).catch(() => {
            if (currentTaskId !== activeLoadTaskId) return;
            fontLoadStatus.classList.remove('success');
            previewContainer.classList.remove('loading');
            fontLoadStatus.querySelector('.status-text').textContent = message('フォントの読み込みを確認できませんでした（代替書体で表示される場合があります）', 'Font loading could not be verified. A fallback font may be displayed.');
        });
    };

    const applyTypography = () => {
        if (!fontSelect || !previewContainer) return;
        if (previewFaceTimer !== null) { window.clearTimeout(previewFaceTimer); previewFaceTimer = null; }
        ++activeCopyTaskId;
        resetCopyStatus();
        const font = fontSelect.value;
        const size = sizeSlider.value;
        const weight = weightSelect.value;
        const spacing = spacingSlider.value;
        const height = heightSlider.value;

        // Accessibility: Update slider current state values dynamically
        sizeSlider.setAttribute('aria-valuenow', size);
        spacingSlider.setAttribute('aria-valuenow', spacing);
        heightSlider.setAttribute('aria-valuenow', height);

        // Update display labels
        valSize.textContent = `${size}px`;
        valSpacing.textContent = `${spacing}em`;
        valHeight.textContent = height;

        const weights = previewFontWeights(weight);
        verifyPreviewFaces(font, weight, weights);

        // Apply styles to main preview paper
        previewContainer.style.fontFamily = font;
        previewTitle.style.fontFamily = activeHeadingFont || font;
        previewTitle.style.fontSize = `${Math.round(size * 1.5)}px`;
        previewTitle.style.fontWeight = weights.title;
        previewTitle.style.letterSpacing = `${spacing}em`;
        previewTitle.style.lineHeight = height;

        previewPara.style.fontFamily = font;
        previewPara.style.fontSize = `${size}px`;
        previewPara.style.fontWeight = weight;
        previewPara.style.letterSpacing = `${spacing}em`;
        previewPara.style.lineHeight = height;

        previewBtn.style.fontFamily = activeHeadingFont || font;
        previewBtn.style.fontWeight = weights.button;

        // Cache raw code strings
        rawCSSCode = generateCSSString(font, size, weight, spacing, height, activeHeadingFont);
        rawHTMLCode = generateHTMLString(font, activeHeadingFont);

        // Inject colorized rich highlight code
        outputCss.innerHTML = highlightCSS(rawCSSCode);
        outputHtml.innerHTML = highlightHTML(escapeHTML(rawHTMLCode));
    };

    // --- 6. Code Copy Tabs Manager ---
    const tabButtons = document.querySelectorAll('.code-tab-btn');
    const tabPanels = document.querySelectorAll('.code-tab-panel');

    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            ++activeCopyTaskId;
            const targetTab = btn.getAttribute('data-tab');
            resetCopyStatus(targetTab);
            
            tabButtons.forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-selected', 'false');
            });
            tabPanels.forEach(p => p.classList.remove('active'));

            btn.classList.add('active');
            btn.setAttribute('aria-selected', 'true');
            document.getElementById(`panel-${targetTab}`).classList.add('active');
        });
    });

    function reportOutcome(kind) {
  if (!["compare_start","copy_css","copy_import"].includes(kind)) return;
  try {
    if (typeof window.KatakataAnalytics?.trackToolOutcome === 'function') {
      window.KatakataAnalytics.trackToolOutcome(kind); return;
    }
    const pending = window.__katakataPendingToolOutcomes ||= [];
    if (Array.isArray(pending) && pending.length < 16 && !pending.includes(kind)) pending.push(kind);
  } catch (_) {}
}
    const trackStart = event => { if (event?.isTrusted) reportOutcome('compare_start'); };

    // --- 7. 見本市は書体別サンプル文を残し、フォントだけ遅延読み込みする ---
    const pairingBtns = document.querySelectorAll('.pairing-preset-btn');
    const pairingStatus = document.getElementById('pairing-status');
    const clearPairingUI = () => {
        activeHeadingFont = null;
        pairingBtns.forEach(b => b.classList.remove('active'));
        if (pairingStatus) pairingStatus.textContent = '';
    };

    pairingBtns.forEach(btn => {
        btn.addEventListener('click', (event) => {
            trackStart(event);
            const key = btn.getAttribute('data-pairing');
            if (key === 'single' || !PAIRING_PRESETS[key]) {
                clearPairingUI();
                applyTypography();
                return;
            }
            const p = PAIRING_PRESETS[key];
            activeHeadingFont = p.heading;
            fontSelect.value = p.body;
            updateWeightOptions(p.body);
            weightSelect.value = p.weight;
            sizeSlider.value = p.size;
            spacingSlider.value = p.spacing;
            heightSlider.value = p.height;
            pairingBtns.forEach(b => b.classList.toggle('active', b === btn));
            if (pairingStatus) pairingStatus.textContent = message(p.labelJa, p.labelEn);
            applyTypography();
        });
    });

    fontSelect.addEventListener('change', (event) => {
        trackStart(event);
        clearPairingUI();
        updateWeightOptions(fontSelect.value);
        applyTypography();
    });

    const applyUserTypography = (event) => {
        trackStart(event);
        applyTypography();
    };
    sizeSlider.addEventListener('input', applyUserTypography);
    weightSelect.addEventListener('change', applyUserTypography);
    spacingSlider.addEventListener('input', applyUserTypography);
    heightSlider.addEventListener('input', applyUserTypography);
    const onPreviewTextInput = (event) => {
        trackStart(event);
        // Invalidate a pending result immediately, then recheck after typing pauses.
        ++activeLoadTaskId;
        if (previewFaceTimer !== null) window.clearTimeout(previewFaceTimer);
        fontLoadStatus.classList.remove('active', 'success');
        previewContainer.classList.remove('loading');
        previewFaceTimer = window.setTimeout(() => {
            previewFaceTimer = null;
            verifyPreviewFaces(fontSelect.value, weightSelect.value);
        }, 120);
    };
    previewTitle.addEventListener('input', onPreviewTextInput);
    previewPara.addEventListener('input', onPreviewTextInput);

    updateWeightOptions(fontSelect.value);
    applyTypography();

    const showcase = document.getElementById('section-showcase');
    const loadShowcaseFonts = () => {
        Object.keys(FONTS).forEach((fontFamily) => {
            if (!loadedFonts.has(fontFamily)) {
                loadFontOnDemand(fontFamily).catch(() => {});
            }
        });
    };
    if (showcase && 'IntersectionObserver' in window) {
        const showcaseObserver = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                loadShowcaseFonts();
                showcaseObserver.disconnect();
            }
        }, { rootMargin: '200px 0px' });
        showcaseObserver.observe(showcase);
    } else {
        window.setTimeout(loadShowcaseFonts, 1500);
    }

    // --- 8. Copy to Clipboard (High-Fidelity Raw Copier) ---
    if (copyBtn) {
    copyBtn.addEventListener('click', (event) => {
        trackStart(event);
        const copyTaskId = ++activeCopyTaskId;
        const activeTab = document.querySelector('.code-tab-btn.active').getAttribute('data-tab');
        
        // Copy the raw cached text, NEVER copying the decorative span highlight HTML elements!
        const textToCopy = activeTab === 'css' ? rawCSSCode : rawHTMLCode;
        
        const copyText = (text) => {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                return Promise.resolve().then(() => navigator.clipboard.writeText(text)).catch(() => {
                    if (copyTaskId !== activeCopyTaskId) throw new Error('stale copy');
                    return fallbackCopy(text);
                });
            }
            return fallbackCopy(text);
        };

        const fallbackCopy = (text) => {
            return new Promise((resolve, reject) => {
                let ta;
                const previousFocus = document.activeElement;
                try {
                    ta = document.createElement('textarea');
                    ta.value = text;
                    ta.setAttribute('readonly', '');
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    const ok = document.execCommand('copy');
                    if (ok) resolve(); else reject(new Error('copy failed'));
                } catch (e) { reject(e); } finally {
                    if (ta) ta.remove();
                    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
                }
            });
        };

        copyText(textToCopy).then(() => {
            if (copyTaskId !== activeCopyTaskId) return;
            if (event?.isTrusted) reportOutcome(activeTab === 'css' ? 'copy_css' : 'copy_import');
            const btnText = copyBtn.querySelector('.btn-text');
            const btnIcon = copyBtn.querySelector('.material-symbols-rounded');
            if (btnText) btnText.textContent = activeTab === 'css' ? message('CSSコピー成功！', 'CSS copied!') : message('インポートタグをコピーしました！', 'Import tags copied!');
            if (btnIcon) btnIcon.textContent = 'done';
            window.setTimeout(() => {
                if (copyTaskId !== activeCopyTaskId) return;
                resetCopyStatus();
            }, 2000);
        }).catch(() => {
            if (copyTaskId !== activeCopyTaskId) return;
            const btnText = copyBtn.querySelector('.btn-text');
            if (btnText) btnText.textContent = message('コピーに失敗しました', 'Copy failed');
            window.setTimeout(() => {
                if (copyTaskId !== activeCopyTaskId) return;
                resetCopyStatus();
            }, 2000);
        });
    });
    }

    // --- 9. Scroll to Top ---
    const scrollTopBtn = document.getElementById('scroll-top-btn');
    if (scrollTopBtn) {
        window.addEventListener('scroll', () => {
            if (window.scrollY > 400) {
                scrollTopBtn.classList.add('visible');
            } else {
                scrollTopBtn.classList.remove('visible');
            }
        });

        scrollTopBtn.addEventListener('click', () => {
            window.scrollTo({
                top: 0,
                behavior: 'smooth'
            });
        });
    }
});
