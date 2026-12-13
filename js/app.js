// ==========================================================================
// STOU Law Exam Prep (ติวสอบ นิติศาสตร์ มสธ. ชุดวิชา 40101) - Core Application
// ==========================================================================

(function () {
  'use strict';

  const STORAGE_KEY = 'stou_law_40101_state_v1';
  const CHOICE_LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ'];

  const units = (window.STOU_UNITS || []).slice().sort((a, b) => a.number - b.number);
  const allQuestionsMap = new Map();
  units.forEach((u) => {
    u.questions.forEach((q) => {
      allQuestionsMap.set(q.id, Object.assign({}, q, { unitId: u.id, unitNumber: u.number, unitTitle: u.title }));
    });
  });

  // Persistent State
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          theme: parsed.theme || 'light',
          stats: parsed.stats || {}, // { [qid]: { correct: bool, attempts: num, right: num } }
          wrongIds: Array.isArray(parsed.wrongIds) ? parsed.wrongIds : [],
          bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
          examHistory: Array.isArray(parsed.examHistory) ? parsed.examHistory : []
        };
      }
    } catch (e) {
      console.warn('Could not read localStorage:', e);
    }
    return { theme: 'light', stats: {}, wrongIds: [], bookmarks: [], examHistory: [] };
  }

  let appState = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (e) {
      console.warn('Could not save localStorage:', e);
    }
    updateNavBadges();
  }

  // Session UI State
  let currentView = 'dashboard';
  let summaryState = {
    selectedUnitId: units[0] ? units[0].id : 'all',
    searchQuery: ''
  };
  let flashcardState = {
    unitFilter: 'all',
    deck: [],
    index: 0,
    flipped: false
  };
  let quizSession = null; // Active practice or mock exam session
  let timerInterval = null;
  let reviewTab = 'wrong'; // 'wrong' | 'bookmarks'

  // Practice & Exam Setup Defaults
  let practiceConfig = {
    unitId: 'all',
    filterMode: 'all', // 'all' | 'unmastered'
    shuffle: true
  };
  let examConfig = {
    selectedUnits: units.map((u) => u.id),
    questionCount: 30
  };

  // Utility helpers
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightText(htmlText, query) {
    if (!query || !query.trim()) return htmlText;
    const escapedQ = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match only text outside HTML tags
    const regex = new RegExp(`(${escapedQ})(?![^<]*>)`, 'gi');
    return htmlText.replace(regex, '<mark style="background:#fde047;color:#0f172a;padding:0 2px;border-radius:3px;">$1</mark>');
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // Theme handling
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', appState.theme);
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.textContent = appState.theme === 'dark' ? '☀️' : '🌙';
      btn.title = appState.theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืดอ่านสบายตา';
    }
  }

  function toggleTheme() {
    appState.theme = appState.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState();
  }

  // Navigation & Badges
  function updateNavBadges() {
    const reviewCount = new Set([...appState.wrongIds, ...appState.bookmarks]).size;
    const badge = document.getElementById('review-badge');
    if (badge) {
      badge.textContent = reviewCount;
      badge.style.display = reviewCount > 0 ? 'inline-block' : 'none';
    }
  }

  function navigate(view, options) {
    // Warn if leaving active timed exam
    if (
      quizSession &&
      quizSession.mode === 'exam' &&
      !quizSession.finished &&
      view !== 'exam'
    ) {
      const ok = window.confirm('คุณกำลังทำข้อสอบจำลองจับเวลาอยู่ หากออกตอนนี้การสอบรอบนี้จะสิ้นสุดลง ยืนยันหรือไม่?');
      if (!ok) return;
      stopTimer();
      quizSession = null;
    }

    if (view !== 'exam' && view !== 'practice') {
      stopTimer();
    }

    currentView = view;

    if (options && options.unitId && view === 'summary') {
      summaryState.selectedUnitId = options.unitId;
      summaryState.searchQuery = '';
    }

    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  // Stats computation
  function getOverallStats() {
    const totalQuestions = allQuestionsMap.size;
    let attemptedCount = 0;
    let masteredCount = 0;
    let totalAttempts = 0;
    let totalRight = 0;

    allQuestionsMap.forEach((_, qid) => {
      const st = appState.stats[qid];
      if (st && st.attempts > 0) {
        attemptedCount++;
        totalAttempts += st.attempts;
        totalRight += st.right || 0;
        if (st.correct) masteredCount++;
      }
    });

    const accuracy = totalAttempts > 0 ? Math.round((totalRight / totalAttempts) * 100) : 0;
    return { totalQuestions, attemptedCount, masteredCount, accuracy };
  }

  function getUnitStats(unit) {
    const total = unit.questions.length;
    let mastered = 0;
    let attempted = 0;
    unit.questions.forEach((q) => {
      const st = appState.stats[q.id];
      if (st && st.attempts > 0) {
        attempted++;
        if (st.correct) mastered++;
      }
    });
    const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
    return { total, mastered, attempted, pct };
  }

  // ==========================================================================
  // VIEW 1: DASHBOARD
  // ==========================================================================
  function renderDashboard(root) {
    const overall = getOverallStats();
    const reviewTotal = new Set([...appState.wrongIds, ...appState.bookmarks]).size;

    const unitCardsHtml = units
      .map((u) => {
        const st = getUnitStats(u);
        const pillClass = st.pct >= 60 ? 'unit-score-pill good' : 'unit-score-pill';
        const pillText = st.attempted === 0 ? 'ยังไม่เริ่มทำ' : `แม่นยำ ${st.pct}%`;
        const topicsHtml = u.topics.map((t) => `<li>${escapeHtml(t)}</li>`).join('');

        return `
          <article class="unit-card">
            <div>
              <div class="unit-top">
                <span class="unit-number">หน่วยที่ ${u.number}</span>
                <span class="${pillClass}">${pillText}</span>
              </div>
              <h3 class="unit-title">${escapeHtml(u.title)}</h3>
              <p class="unit-author">ผู้แต่ง: ${escapeHtml(u.author)}</p>
              <ul class="unit-topics">${topicsHtml}</ul>
            </div>
            <div>
              <div class="progress-bar-wrap">
                <div class="progress-meta">
                  <span>ความเข้าใจรายข้อ</span>
                  <span>ทำถูก ${st.mastered} / ${st.total} ข้อ</span>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width: ${st.pct}%"></div>
                </div>
              </div>
              <div class="unit-actions">
                <button class="btn btn-outline btn-sm" data-action="open-summary" data-unit="${u.id}">
                  📖 สรุปจำง่าย
                </button>
                <button class="btn btn-primary btn-sm" data-action="quick-practice" data-unit="${u.id}">
                  ✍️ ทำข้อสอบ (${st.total})
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    // Locked future batch cards (Units 6-10 and 11-15)
    const futureBatchesHtml = `
      <article class="unit-card locked">
        <div>
          <div class="unit-top">
            <span class="unit-number">หน่วยที่ 6 – 10 (ชุดถัดไป)</span>
            <span class="unit-score-pill">รออัปโหลดไฟล์</span>
          </div>
          <h3 class="unit-title">รองรับเนื้อหาชุดที่ 2 (หน่วยที่ 6–10)</h3>
          <p class="unit-author">โครงสร้างเว็บออกแบบแยกโมดูลไว้พร้อมแล้ว</p>
          <ul class="unit-topics">
            <li>ส่งไฟล์ PDF หน่วยที่ 6–10 อีก 5 ไฟล์เพื่อเติมเนื้อหาได้ทันที</li>
            <li>ระบบสรุป บัตรคำ และคลังข้อสอบจะเชื่อมต่ออัตโนมัติ</li>
          </ul>
        </div>
      </article>
      <article class="unit-card locked">
        <div>
          <div class="unit-top">
            <span class="unit-number">หน่วยที่ 11 – 15 (ชุดสุดท้าย)</span>
            <span class="unit-score-pill">รออัปโหลดไฟล์</span>
          </div>
          <h3 class="unit-title">รองรับเนื้อหาชุดที่ 3 (หน่วยที่ 11–15)</h3>
          <p class="unit-author">ครบทั้ง 15 หน่วยของชุดวิชานิติศาสตร์ มสธ.</p>
          <ul class="unit-topics">
            <li>รองรับการจำลองสอบปลายภาคแบบสุ่มครบทั้ง 15 หน่วย</li>
            <li>เก็บสถิติความแม่นยำต่อเนื่องในเครื่องเดียว</li>
          </ul>
        </div>
      </article>
    `;

    const historyHtml =
      appState.examHistory.length > 0
        ? `
        <div class="section-header">
          <h3 class="section-title">📊 ประวัติการจำลองสอบล่าสุด</h3>
        </div>
        <div class="unit-breakdown-grid">
          ${appState.examHistory
            .slice(0, 4)
            .map(
              (h) => `
            <div class="breakdown-item">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>คะแนน ${h.score}/${h.total} (${h.pct}%)</span>
                <span style="color:${h.pct >= 60 ? 'var(--success)' : 'var(--danger)'}">${h.pct >= 60 ? 'ผ่านเกณฑ์' : 'ควรทบทวน'}</span>
              </div>
              <small style="color:var(--text-muted);">${escapeHtml(h.date)} • ใช้เวลา ${escapeHtml(h.duration)}</small>
            </div>
          `
            )
            .join('')}
        </div>
      `
        : '';

    root.innerHTML = `
      <section class="hero-card">
        <div class="hero-info">
          <span class="course-tag">ชุดวิชา 40101 • สาขาวิชานิติศาสตร์ มสธ.</span>
          <h2>ความรู้เบื้องต้นเกี่ยวกับกฎหมายทั่วไป (หน่วยที่ 1–5)</h2>
          <p>
            ระบบติวสอบรูปแบบปรนัย 5 ตัวเลือก (ก–จ) มาตรฐาน มสธ. พร้อมชีทสรุปตารางเปรียบเทียบ สูตรลัดช่วยจำ
            บัตรคำพลิกทบทวน และคำอธิบายเจาะลึกทุกข้อ (ทำงานรวดเร็ว ออฟไลน์ได้ 100% และฟรีทั้งหมด)
          </p>
          <div class="hero-actions">
            <button class="btn btn-primary" data-action="go-view" data-target="exam">
              ⏱️ จำลองสอบจริงจับเวลา
            </button>
            <button class="btn btn-accent" data-action="go-view" data-target="summary">
              📖 อ่านหน้าสรุปสูตรลัด
            </button>
            <button class="btn btn-outline" data-action="go-view" data-target="flashcards">
              🗂️ บัตรคำช่วยจำ (${units.reduce((acc, u) => acc + u.flashcards.length, 0)} ใบ)
            </button>
            ${
              reviewTotal > 0
                ? `<button class="btn btn-outline" data-action="go-view" data-target="review">
                    ⭐ ทบทวนข้อผิด/ติดดาว (${reviewTotal})
                  </button>`
                : ''
            }
          </div>
        </div>
        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-value">${overall.totalQuestions}</div>
            <div class="stat-label">คลังข้อสอบ (ข้อ)</div>
          </div>
          <div class="stat-box">
            <div class="stat-value">${overall.masteredCount}/${overall.totalQuestions}</div>
            <div class="stat-label">ข้อที่ทำถูกแล้ว</div>
          </div>
          <div class="stat-box">
            <div class="stat-value accent">${overall.accuracy}%</div>
            <div class="stat-label">ความแม่นยำสะสม</div>
          </div>
          <div class="stat-box">
            <div class="stat-value">${reviewTotal}</div>
            <div class="stat-label">ข้อผิด / ติดดาว</div>
          </div>
        </div>
      </section>

      <div class="section-header">
        <h3 class="section-title">📚 เนื้อหาและข้อสอบแบ่งตามหน่วยการเรียน (หน่วยที่ 1–5)</h3>
        ${
          overall.attemptedCount > 0
            ? `<button class="btn btn-outline btn-sm" id="reset-progress-btn">ล้างสถิติเริ่มต้นใหม่</button>`
            : ''
        }
      </div>

      <section class="units-grid">
        ${unitCardsHtml}
        ${futureBatchesHtml}
      </section>

      ${historyHtml}
    `;

    // Bind events
    root.querySelectorAll('[data-action="go-view"]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-target')));
    });

    root.querySelectorAll('[data-action="open-summary"]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('summary', { unitId: btn.getAttribute('data-unit') }));
    });

    root.querySelectorAll('[data-action="quick-practice"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        startPracticeQuiz(btn.getAttribute('data-unit'), 'all', true);
      });
    });

    const resetBtn = document.getElementById('reset-progress-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (window.confirm('ต้องการล้างสถิติการทำข้อสอบและรายการข้อที่ผิดทั้งหมดหรือไม่? (รายการติดดาวยังคงอยู่)')) {
          appState.stats = {};
          appState.wrongIds = [];
          appState.examHistory = [];
          saveState();
          render();
        }
      });
    }
  }

  // ==========================================================================
  // VIEW 2: SMART SUMMARY (หน้าสรุปเนื้อหาจำง่าย)
  // ==========================================================================
  function buildUnitSummaryHtml(unit, query) {
    const q = (query || '').trim().toLowerCase();

    const matchingMnemonics = unit.mnemonics.filter((m) => !q || m.toLowerCase().includes(q));
    const sectionsHtml = unit.sections
      .map((sec) => {
        const blocksHtml = sec.blocks
          .filter((b) => {
            if (!q) return true;
            const blob = [
              sec.title,
              b.heading,
              ...(b.points || []),
              b.tip || '',
              b.trap || '',
              b.table ? b.table.headers.join(' ') + ' ' + b.table.rows.map((r) => r.join(' ')).join(' ') : ''
            ]
              .join(' ')
              .toLowerCase();
            return blob.includes(q);
          })
          .map((b) => {
            const pointsHtml =
              b.points && b.points.length
                ? `<ul class="concept-points">
                    ${b.points.map((pt) => `<li>${highlightText(pt, query)}</li>`).join('')}
                  </ul>`
                : '';

            const tableHtml = b.table
              ? `<div class="table-responsive">
                  <table class="comp-table">
                    <thead>
                      <tr>${b.table.headers.map((h) => `<th>${highlightText(escapeHtml(h), query)}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                      ${b.table.rows
                        .map(
                          (row) =>
                            `<tr>${row
                              .map((cell, idx) => {
                                const formatted = escapeHtml(cell).replace(/\n/g, '<br>');
                                return `<td>${idx === 0 ? `<strong>${highlightText(formatted, query)}</strong>` : highlightText(formatted, query)}</td>`;
                              })
                              .join('')}</tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : '';

            const tipHtml = b.tip
              ? `<div class="tip-box"><strong>💡 เกร็ดจำแม่น:</strong> ${highlightText(escapeHtml(b.tip), query)}</div>`
              : '';

            const trapHtml = b.trap
              ? `<div class="exam-trap-box"><strong>⚠️ ระวังจุดหลอกในห้องสอบ:</strong> ${highlightText(escapeHtml(b.trap), query)}</div>`
              : '';

            return `
              <div class="concept-block">
                <h4>${highlightText(escapeHtml(b.heading), query)}</h4>
                ${pointsHtml}
                ${tableHtml}
                ${tipHtml}
                ${trapHtml}
              </div>
            `;
          })
          .join('');

        if (!blocksHtml) return '';
        return `
          <div class="summary-section">
            <h3 class="summary-section-title">📌 ${highlightText(escapeHtml(sec.title), query)}</h3>
            ${blocksHtml}
          </div>
        `;
      })
      .join('');

    if (q && !sectionsHtml && matchingMnemonics.length === 0) {
      return '';
    }

    return `
      <div class="summary-content-card" style="margin-bottom: 1.5rem;">
        <div class="summary-header">
          <div>
            <span class="course-tag">สรุปเข้ม หน่วยที่ ${unit.number}</span>
            <h2>${highlightText(escapeHtml(unit.title), query)}</h2>
            <p style="color:var(--text-muted);font-size:0.88rem;margin-top:0.25rem;">
              ผู้แต่งเอกสารการสอน: ${escapeHtml(unit.author)}
            </p>
            <p style="color:var(--text-secondary);font-size:0.94rem;margin-top:0.45rem;">
              ${escapeHtml(unit.overview)}
            </p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;" class="no-print">
            <button class="btn btn-outline btn-sm" onclick="window.print()">🖨️ พิมพ์ชีทสรุป</button>
            <button class="btn btn-primary btn-sm" data-action="practice-from-summary" data-unit="${unit.id}">
              ✍️ ทำข้อสอบหน่วยที่ ${unit.number}
            </button>
          </div>
        </div>

        ${
          matchingMnemonics.length > 0
            ? `<div class="mnemonic-banner">
                <h4>⚡ สูตรลัดช่วยจำเข้าห้องสอบ (หน่วยที่ ${unit.number})</h4>
                <ul class="mnemonic-list">
                  ${matchingMnemonics.map((m) => `<li>• ${highlightText(escapeHtml(m), query)}</li>`).join('')}
                </ul>
              </div>`
            : ''
        }

        ${sectionsHtml}
      </div>
    `;
  }

  function renderSummary(root) {
    const isSearching = summaryState.searchQuery.trim().length > 0;
    const targetUnits =
      isSearching || summaryState.selectedUnitId === 'all'
        ? units
        : units.filter((u) => u.id === summaryState.selectedUnitId);

    const cardsHtml = targetUnits.map((u) => buildUnitSummaryHtml(u, summaryState.searchQuery)).join('');

    root.innerHTML = `
      <div class="summary-layout">
        <aside class="sidebar-card">
          <div class="search-box">
            <span class="search-icon">🔍</span>
            <input
              type="search"
              id="summary-search-input"
              class="search-input"
              placeholder="ค้นหาคำสำคัญ เช่น เคลเซน, พ.ร.ก., มาตรา 4..."
              value="${escapeHtml(summaryState.searchQuery)}"
            />
          </div>
          <div class="sidebar-title">เลือกหน่วยการเรียน</div>
          <div class="unit-selector-list">
            ${units
              .map(
                (u) => `
              <button
                class="unit-select-item ${!isSearching && summaryState.selectedUnitId === u.id ? 'active' : ''}"
                data-select-unit="${u.id}"
              >
                หน่วยที่ ${u.number}
                <small>${escapeHtml(u.title)}</small>
              </button>
            `
              )
              .join('')}
            <button
              class="unit-select-item ${!isSearching && summaryState.selectedUnitId === 'all' ? 'active' : ''}"
              data-select-unit="all"
            >
              📑 ดูรวมทุกหน่วย (1–5)
              <small>เหมาะสำหรับค้นหาหรือสั่งพิมพ์รวดเดียว</small>
            </button>
          </div>
        </aside>

        <div id="summary-results-pane">
          ${
            cardsHtml ||
            `<div class="empty-state">
              <h3>ไม่พบเนื้อหาที่ตรงกับคำค้นหา "${escapeHtml(summaryState.searchQuery)}"</h3>
              <p style="margin-top:0.5rem;">ลองเปลี่ยนคำค้นหา เช่น ชื่อนักปราชญ์ ประเภทกฎหมาย หรือเลขมาตรา</p>
            </div>`
          }
        </div>
      </div>
    `;

    const searchInput = document.getElementById('summary-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        summaryState.searchQuery = e.target.value;
        const pane = document.getElementById('summary-results-pane');
        const searching = summaryState.searchQuery.trim().length > 0;
        const listUnits =
          searching || summaryState.selectedUnitId === 'all'
            ? units
            : units.filter((u) => u.id === summaryState.selectedUnitId);
        const updated = listUnits.map((u) => buildUnitSummaryHtml(u, summaryState.searchQuery)).join('');
        pane.innerHTML =
          updated ||
          `<div class="empty-state">
            <h3>ไม่พบเนื้อหาที่ตรงกับคำค้นหา "${escapeHtml(summaryState.searchQuery)}"</h3>
            <p style="margin-top:0.5rem;">ลองใช้คำสั้นลง เช่น "ออสติน", "พ.ร.ฎ.", "จารีต", "กฤษฎีกา"</p>
          </div>`;
        bindSummaryPracticeButtons(pane);
      });
    }

    root.querySelectorAll('[data-select-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        summaryState.selectedUnitId = btn.getAttribute('data-select-unit');
        summaryState.searchQuery = '';
        renderSummary(root);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    bindSummaryPracticeButtons(root);
  }

  function bindSummaryPracticeButtons(container) {
    container.querySelectorAll('[data-action="practice-from-summary"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        startPracticeQuiz(btn.getAttribute('data-unit'), 'all', true);
      });
    });
  }

  // ==========================================================================
  // VIEW 3: FLASHCARDS (บัตรคำช่วยจำ)
  // ==========================================================================
  function rebuildFlashcardDeck(shouldShuffle) {
    const sourceUnits =
      flashcardState.unitFilter === 'all'
        ? units
        : units.filter((u) => u.id === flashcardState.unitFilter);

    let deck = [];
    sourceUnits.forEach((u) => {
      u.flashcards.forEach((fc) => {
        deck.push({
          unitNumber: u.number,
          unitTitle: u.title,
          q: fc.q,
          a: fc.a,
          trick: fc.trick
        });
      });
    });

    flashcardState.deck = shouldShuffle ? shuffleArray(deck) : deck;
    flashcardState.index = 0;
    flashcardState.flipped = false;
  }

  function renderFlashcards(root) {
    if (!flashcardState.deck.length) {
      rebuildFlashcardDeck(false);
    }
    const card = flashcardState.deck[flashcardState.index];
    const total = flashcardState.deck.length;

    root.innerHTML = `
      <div class="flashcard-container">
        <div class="section-header" style="margin-top:0;">
          <h2 class="section-title">🗂️ บัตรคำช่วยจำ (Flashcards ทบทวนไว)</h2>
          <span style="font-weight:700;color:var(--primary);">ใบที่ ${flashcardState.index + 1} / ${total}</span>
        </div>

        <div class="flashcard-controls">
          <select id="fc-unit-select" class="select-input" style="max-width:340px;">
            <option value="all" ${flashcardState.unitFilter === 'all' ? 'selected' : ''}>รวมทุกหน่วย (หน่วยที่ 1–5)</option>
            ${units
              .map(
                (u) =>
                  `<option value="${u.id}" ${flashcardState.unitFilter === u.id ? 'selected' : ''}>หน่วยที่ ${u.number}: ${escapeHtml(u.title)}</option>`
              )
              .join('')}
          </select>
          <button class="btn btn-outline btn-sm" id="fc-shuffle-btn">🔀 สับเปลี่ยนลำดับการ์ด</button>
        </div>

        <div class="flashcard-stage" id="fc-stage" tabindex="0" role="button" aria-label="คลิกเพื่อพลิกบัตรคำ">
          <div class="flashcard-inner ${flashcardState.flipped ? 'flipped' : ''}">
            <span class="fc-tag">หน่วยที่ ${card.unitNumber}</span>
            <span class="fc-side-label">${flashcardState.flipped ? 'เฉลย & สูตรจำ' : 'คำถาม'}</span>

            ${
              !flashcardState.flipped
                ? `<div class="fc-question">${escapeHtml(card.q)}</div>`
                : `
                  <div style="font-size:0.88rem;color:var(--text-muted);margin-top:0.5rem;">${escapeHtml(card.q)}</div>
                  <div class="fc-answer"><strong>คำตอบ:</strong> ${escapeHtml(card.a)}</div>
                  <div class="fc-trick">⚡ สูตรจำ: ${escapeHtml(card.trick)}</div>
                `
            }

            <span class="fc-hint">แตะที่การ์ด หรือกดปุ่ม Spacebar เพื่อพลิกดู${flashcardState.flipped ? 'คำถาม' : 'คำตอบ'}</span>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;gap:0.75rem;">
          <button class="btn btn-outline" id="fc-prev-btn" ${flashcardState.index === 0 ? 'disabled' : ''}>
            ← ก่อนหน้า
          </button>
          <button class="btn btn-accent" id="fc-flip-btn">
            🔄 พลิกการ์ด
          </button>
          <button class="btn btn-primary" id="fc-next-btn" ${flashcardState.index >= total - 1 ? 'disabled' : ''}>
            ใบถัดไป →
          </button>
        </div>
      </div>
    `;

    document.getElementById('fc-unit-select').addEventListener('change', (e) => {
      flashcardState.unitFilter = e.target.value;
      rebuildFlashcardDeck(false);
      renderFlashcards(root);
    });

    document.getElementById('fc-shuffle-btn').addEventListener('click', () => {
      rebuildFlashcardDeck(true);
      renderFlashcards(root);
    });

    const flipFn = () => {
      flashcardState.flipped = !flashcardState.flipped;
      renderFlashcards(root);
    };

    document.getElementById('fc-stage').addEventListener('click', flipFn);
    document.getElementById('fc-flip-btn').addEventListener('click', flipFn);

    document.getElementById('fc-prev-btn').addEventListener('click', () => {
      if (flashcardState.index > 0) {
        flashcardState.index--;
        flashcardState.flipped = false;
        renderFlashcards(root);
      }
    });

    document.getElementById('fc-next-btn').addEventListener('click', () => {
      if (flashcardState.index < total - 1) {
        flashcardState.index++;
        flashcardState.flipped = false;
        renderFlashcards(root);
      }
    });
  }

  // ==========================================================================
  // VIEW 4 & 5: PRACTICE QUIZ & MOCK EXAM ENGINE
  // ==========================================================================
  function startPracticeQuiz(unitId, filterMode, shouldShuffle, customQuestionIds) {
    let pool = [];
    if (Array.isArray(customQuestionIds) && customQuestionIds.length > 0) {
      pool = customQuestionIds.map((id) => allQuestionsMap.get(id)).filter(Boolean);
    } else {
      const targetUnits = unitId === 'all' ? units : units.filter((u) => u.id === unitId);
      targetUnits.forEach((u) => {
        u.questions.forEach((q) => {
          pool.push(allQuestionsMap.get(q.id));
        });
      });
      if (filterMode === 'unmastered') {
        pool = pool.filter((q) => !(appState.stats[q.id] && appState.stats[q.id].correct));
      }
    }

    if (pool.length === 0) {
      window.alert('คุณทำข้อสอบในหมวดนี้ถูกต้องครบทุกข้อแล้ว! ระบบจะเปิดแบบทบทวนทุกข้อให้แทน');
      return startPracticeQuiz(unitId, 'all', shouldShuffle);
    }

    if (shouldShuffle) {
      pool = shuffleArray(pool);
    }

    stopTimer();
    quizSession = {
      mode: 'practice',
      title:
        Array.isArray(customQuestionIds) && customQuestionIds.length > 0
          ? 'โหมดทบทวนจุดอ่อน / ข้อที่ติดดาว'
          : unitId === 'all'
          ? 'ฝึกทำข้อสอบรวมทุกหน่วย (หน่วยที่ 1–5)'
          : `ฝึกทำข้อสอบ หน่วยที่ ${units.find((u) => u.id === unitId).number}`,
      questions: pool,
      answers: {}, // { [index]: selectedChoiceIdx }
      currentIndex: 0,
      finished: false,
      startedAt: Date.now(),
      isReviewRetry: Boolean(customQuestionIds)
    };

    currentView = 'practice';
    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === 'practice');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  function startMockExam() {
    let pool = [];
    units
      .filter((u) => examConfig.selectedUnits.includes(u.id))
      .forEach((u) => {
        u.questions.forEach((q) => pool.push(allQuestionsMap.get(q.id)));
      });

    if (pool.length === 0) {
      window.alert('กรุณาเลือกอย่างน้อย 1 หน่วยการเรียนเพื่อเริ่มจำลองสอบ');
      return;
    }

    pool = shuffleArray(pool).slice(0, Math.min(examConfig.questionCount, pool.length));
    // Standard STOU pacing: ~1.5 minutes per question
    const totalSeconds = pool.length * 90;

    stopTimer();
    quizSession = {
      mode: 'exam',
      title: `จำลองสอบจริง มสธ. (${pool.length} ข้อ)`,
      questions: pool,
      answers: {},
      currentIndex: 0,
      finished: false,
      startedAt: Date.now(),
      remainingSeconds: totalSeconds,
      totalSeconds: totalSeconds
    };

    timerInterval = setInterval(() => {
      if (!quizSession || quizSession.finished || quizSession.mode !== 'exam') {
        stopTimer();
        return;
      }
      quizSession.remainingSeconds--;
      const timerEl = document.getElementById('exam-timer-box');
      if (timerEl) {
        timerEl.textContent = `⏱️ ${formatTime(quizSession.remainingSeconds)}`;
        timerEl.classList.toggle('warning', quizSession.remainingSeconds <= 180);
      }
      if (quizSession.remainingSeconds <= 0) {
        stopTimer();
        finishQuizSession(true);
      }
    }, 1000);

    render();
  }

  function recordQuestionResult(questionId, isCorrect) {
    const prev = appState.stats[questionId] || { correct: false, attempts: 0, right: 0 };
    appState.stats[questionId] = {
      correct: isCorrect,
      attempts: prev.attempts + 1,
      right: (prev.right || 0) + (isCorrect ? 1 : 0)
    };

    if (!isCorrect) {
      if (!appState.wrongIds.includes(questionId)) {
        appState.wrongIds.push(questionId);
      }
    } else {
      // Remove from wrongIds once answered right!
      appState.wrongIds = appState.wrongIds.filter((id) => id !== questionId);
    }
  }

  function finishQuizSession(autoSubmitted) {
    if (!quizSession || quizSession.finished) return;
    stopTimer();
    quizSession.finished = true;
    quizSession.elapsedSeconds = Math.max(1, Math.round((Date.now() - quizSession.startedAt) / 1000));

    let correctCount = 0;
    quizSession.questions.forEach((q, idx) => {
      const ans = quizSession.answers[idx];
      const isRight = ans === q.answer;
      if (isRight) correctCount++;

      // In exam mode, stats are recorded upon submission
      if (quizSession.mode === 'exam' && ans !== undefined) {
        recordQuestionResult(q.id, isRight);
      } else if (quizSession.mode === 'exam' && ans === undefined) {
        // Unanswered in mock exam counts as wrong for review list
        if (!appState.wrongIds.includes(q.id)) {
          appState.wrongIds.push(q.id);
        }
      }
    });

    const total = quizSession.questions.length;
    const pct = Math.round((correctCount / total) * 100);

    if (quizSession.mode === 'exam') {
      const now = new Date();
      const dateStr = now.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      appState.examHistory.unshift({
        score: correctCount,
        total: total,
        pct: pct,
        date: dateStr,
        duration: formatTime(quizSession.elapsedSeconds)
      });
      appState.examHistory = appState.examHistory.slice(0, 8);
    }

    saveState();
    if (autoSubmitted) {
      window.alert('หมดเวลาทำข้อสอบ! ระบบส่งกระดาษคำตอบและตรวจผลคะแนนให้เรียบร้อยแล้ว');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  function renderPracticeSetup(root) {
    root.innerHTML = `
      <div class="quiz-setup-card">
        <span class="course-tag">โหมดฝึกฝนพร้อมเฉลยทันที</span>
        <h2 style="font-size:1.45rem;font-weight:800;margin-bottom:0.4rem;">✍️ ฝึกทำข้อสอบรายหน่วย (เฉลยละเอียด + สูตรจำรายข้อ)</h2>
        <p style="color:var(--text-secondary);margin-bottom:1.5rem;">
          เลือกคำตอบแล้วรู้ผลทันที พร้อมคำอธิบายหลักกฎหมายและเทคนิคจำง่ายเข้าห้องสอบ เหมาะสำหรับเก็บคะแนนทีละหน่วย
        </p>

        <div class="form-group">
          <label class="form-label" for="prac-unit-select">1. เลือกหน่วยการเรียนที่ต้องการฝึก</label>
          <select id="prac-unit-select" class="select-input">
            <option value="all" ${practiceConfig.unitId === 'all' ? 'selected' : ''}>รวมทุกหน่วย (หน่วยที่ 1–5 • ทั้งหมด ${allQuestionsMap.size} ข้อ)</option>
            ${units
              .map((u) => {
                const st = getUnitStats(u);
                return `<option value="${u.id}" ${practiceConfig.unitId === u.id ? 'selected' : ''}>
                  หน่วยที่ ${u.number}: ${escapeHtml(u.title)} (ทำถูกแล้ว ${st.mastered}/${st.total} ข้อ)
                </option>`;
              })
              .join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">2. รูปแบบการคัดกรองข้อสอบ</label>
          <div class="chip-grid">
            <button type="button" class="chip-option ${practiceConfig.filterMode === 'all' ? 'selected' : ''}" data-prac-filter="all">
              ทำครบทุกข้อในหน่วย
            </button>
            <button type="button" class="chip-option ${practiceConfig.filterMode === 'unmastered' ? 'selected' : ''}" data-prac-filter="unmastered">
              เฉพาะข้อที่ยังไม่เคยทำถูก
            </button>
          </div>
        </div>

        <div class="form-group">
          <label style="display:inline-flex;align-items:center;gap:0.5rem;cursor:pointer;font-weight:600;">
            <input type="checkbox" id="prac-shuffle-chk" ${practiceConfig.shuffle ? 'checked' : ''} />
            สุ่มลำดับข้อสอบเพื่อป้องกันการจำตำแหน่งข้อ
          </label>
        </div>

        <button class="btn btn-primary" id="start-prac-btn" style="width:100%;font-size:1.02rem;padding:0.8rem;">
          🚀 เริ่มฝึกทำข้อสอบทันที
        </button>
      </div>
    `;

    document.getElementById('prac-unit-select').addEventListener('change', (e) => {
      practiceConfig.unitId = e.target.value;
    });

    root.querySelectorAll('[data-prac-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        practiceConfig.filterMode = btn.getAttribute('data-prac-filter');
        renderPracticeSetup(root);
      });
    });

    document.getElementById('prac-shuffle-chk').addEventListener('change', (e) => {
      practiceConfig.shuffle = e.target.checked;
    });

    document.getElementById('start-prac-btn').addEventListener('click', () => {
      startPracticeQuiz(practiceConfig.unitId, practiceConfig.filterMode, practiceConfig.shuffle);
    });
  }

  function renderExamSetup(root) {
    const counts = [15, 30, 50, 75];
    root.innerHTML = `
      <div class="quiz-setup-card">
        <span class="course-tag">โหมดสนามสอบเสมือนจริง มสธ.</span>
        <h2 style="font-size:1.45rem;font-weight:800;margin-bottom:0.4rem;">⏱️ จำลองสอบจริงจับเวลา (ปรนัย 5 ตัวเลือก ก–จ)</h2>
        <p style="color:var(--text-secondary);margin-bottom:1.5rem;">
          ระบบจะสุ่มข้อสอบและจับเวลาเสมือนห้องสอบจริง (ยังไม่แสดงเฉลยจนกว่าจะกดส่งกระดาษคำตอบ) พร้อมวิเคราะห์จุดแข็ง–จุดอ่อนรายหน่วยเมื่อสอบเสร็จ
        </p>

        <div class="form-group">
          <label class="form-label">1. เลือกหน่วยที่ต้องการนำมาออกข้อสอบ</label>
          <div class="chip-grid">
            ${units
              .map((u) => {
                const isSel = examConfig.selectedUnits.includes(u.id);
                return `<button type="button" class="chip-option ${isSel ? 'selected' : ''}" data-exam-unit="${u.id}">
                  ${isSel ? '✓ ' : ''}หน่วยที่ ${u.number}
                </button>`;
              })
              .join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">2. จำนวนข้อสอบและเวลาสอบ</label>
          <div class="chip-grid">
            ${counts
              .map(
                (c) => `
              <button type="button" class="chip-option ${examConfig.questionCount === c ? 'selected' : ''}" data-exam-count="${c}">
                ${c} ข้อ (${Math.round(c * 1.5)} นาที)
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="tip-box" style="margin-bottom:1.35rem;">
          <strong>เกณฑ์มาตรฐาน มสธ.:</strong> คะแนนตั้งแต่ <strong>60% ขึ้นไป</strong> ถือว่าผ่านเกณฑ์ระดับดี และตั้งแต่ <strong>80% ขึ้นไป</strong> มีลุ้นเกียรตินิยม (H)
        </div>

        <button class="btn btn-primary" id="start-exam-btn" style="width:100%;font-size:1.02rem;padding:0.8rem;">
          ⏱️ เริ่มจับเวลาทำข้อสอบจำลอง
        </button>
      </div>
    `;

    root.querySelectorAll('[data-exam-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.getAttribute('data-exam-unit');
        if (examConfig.selectedUnits.includes(uid)) {
          if (examConfig.selectedUnits.length > 1) {
            examConfig.selectedUnits = examConfig.selectedUnits.filter((x) => x !== uid);
          }
        } else {
          examConfig.selectedUnits.push(uid);
        }
        renderExamSetup(root);
      });
    });

    root.querySelectorAll('[data-exam-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        examConfig.questionCount = Number(btn.getAttribute('data-exam-count'));
        renderExamSetup(root);
      });
    });

    document.getElementById('start-exam-btn').addEventListener('click', startMockExam);
  }

  function renderActiveQuiz(root) {
    const qIndex = quizSession.currentIndex;
    const q = quizSession.questions[qIndex];
    const total = quizSession.questions.length;
    const selectedChoice = quizSession.answers[qIndex];
    const isPractice = quizSession.mode === 'practice';
    const hasAnswered = selectedChoice !== undefined;
    const isBookmarked = appState.bookmarks.includes(q.id);
    const answeredTotal = Object.keys(quizSession.answers).length;

    const choicesHtml = q.choices
      .map((choiceText, cIdx) => {
        let btnClass = 'choice-btn';
        if (isPractice && hasAnswered) {
          if (cIdx === q.answer) btnClass += ' correct';
          else if (cIdx === selectedChoice && selectedChoice !== q.answer) btnClass += ' wrong';
        } else if (!isPractice && selectedChoice === cIdx) {
          btnClass += ' selected';
        }

        return `
          <button
            type="button"
            class="${btnClass}"
            data-choice-idx="${cIdx}"
            ${isPractice && hasAnswered ? 'disabled' : ''}
          >
            <span class="choice-letter">${CHOICE_LETTERS[cIdx]}</span>
            <span>${escapeHtml(choiceText)}</span>
          </button>
        `;
      })
      .join('');

    const explanationHtml =
      isPractice && hasAnswered
        ? `
        <div class="explanation-box">
          <div class="exp-status ${selectedChoice === q.answer ? 'is-correct' : 'is-wrong'}">
            ${
              selectedChoice === q.answer
                ? '✅ ตอบถูกต้อง! ยอดเยี่ยมมาก'
                : `❌ ตอบยังไม่ถูก — คำตอบที่ถูกต้องคือ ข้อ ${CHOICE_LETTERS[q.answer]}`
            }
          </div>
          <div class="exp-detail">
            <strong>คำอธิบายละเอียด:</strong> ${escapeHtml(q.explanation)}
          </div>
          <div class="memory-trick-card">
            <strong>⚡ เทคนิคจำง่ายเข้าห้องสอบ</strong>
            ${escapeHtml(q.memoryTrick)}
          </div>
        </div>
      `
        : '';

    const paletteHtml = quizSession.questions
      .map((item, idx) => {
        let cls = 'palette-dot';
        if (idx === qIndex) cls += ' current';
        const ans = quizSession.answers[idx];
        if (ans !== undefined) {
          if (isPractice) {
            cls += ans === item.answer ? ' correct' : ' wrong';
          } else {
            cls += ' answered';
          }
        }
        return `<button type="button" class="${cls}" data-jump-idx="${idx}">${idx + 1}</button>`;
      })
      .join('');

    root.innerHTML = `
      <div class="section-header" style="margin-top:0;">
        <h2 class="section-title">${escapeHtml(quizSession.title)}</h2>
        <button class="btn btn-outline btn-sm" id="quit-quiz-btn">✕ ออกจากการทำข้อสอบ</button>
      </div>

      <div class="quiz-workspace">
        <div class="question-card">
          <div class="q-topbar">
            <div class="q-meta-tags">
              <span style="font-weight:800;color:var(--text);">ข้อที่ ${qIndex + 1} / ${total}</span>
              <span class="q-unit-tag">หน่วยที่ ${q.unitNumber}</span>
              <span class="q-topic-tag">${escapeHtml(q.section)} • ${escapeHtml(q.topic)}</span>
            </div>
            <button type="button" class="bookmark-btn ${isBookmarked ? 'active' : ''}" id="toggle-bookmark-btn">
              ${isBookmarked ? '⭐ ติดดาวไว้แล้ว' : '☆ ติดดาวทบทวน'}
            </button>
          </div>

          <div class="q-prompt">${qIndex + 1}. ${escapeHtml(q.prompt)}</div>

          <div class="choices-list">${choicesHtml}</div>

          ${explanationHtml}

          <div class="q-footer-nav">
            <button class="btn btn-outline" id="prev-q-btn" ${qIndex === 0 ? 'disabled' : ''}>
              ← ข้อก่อนหน้า
            </button>
            <span style="font-size:0.83rem;color:var(--text-muted);">
              คีย์ลัด: กดเลข 1–5 เลือกคำตอบ • ลูกศรซ้าย/ขวา เปลี่ยนข้อ
            </span>
            ${
              qIndex < total - 1
                ? `<button class="btn btn-primary" id="next-q-btn">ข้อถัดไป →</button>`
                : `<button class="btn btn-accent" id="finish-q-btn">🏁 สรุปผลคะแนน</button>`
            }
          </div>
        </div>

        <aside class="quiz-palette-card">
          ${
            !isPractice
              ? `<div id="exam-timer-box" class="timer-display ${quizSession.remainingSeconds <= 180 ? 'warning' : ''}">
                  ⏱️ ${formatTime(quizSession.remainingSeconds)}
                </div>`
              : ''
          }
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.9rem;font-weight:700;">
            <span>แผงนำทางข้อสอบ</span>
            <span style="color:var(--primary);">ทำแล้ว ${answeredTotal}/${total}</span>
          </div>
          <div class="palette-grid">${paletteHtml}</div>
          <button class="btn ${answeredTotal === total ? 'btn-accent' : 'btn-outline'}" id="submit-all-btn" style="width:100%;">
            ${isPractice ? '📊 ดูสรุปคะแนนรอบนี้' : '📩 ส่งกระดาษคำตอบ'}
          </button>
        </aside>
      </div>
    `;

    // Choice selection
    root.querySelectorAll('[data-choice-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cIdx = Number(btn.getAttribute('data-choice-idx'));
        if (isPractice && quizSession.answers[qIndex] !== undefined) return;
        quizSession.answers[qIndex] = cIdx;

        if (isPractice) {
          recordQuestionResult(q.id, cIdx === q.answer);
          saveState();
        }
        renderActiveQuiz(root);
      });
    });

    // Bookmark
    document.getElementById('toggle-bookmark-btn').addEventListener('click', () => {
      if (appState.bookmarks.includes(q.id)) {
        appState.bookmarks = appState.bookmarks.filter((id) => id !== q.id);
      } else {
        appState.bookmarks.push(q.id);
      }
      saveState();
      renderActiveQuiz(root);
    });

    // Navigation
    const prevBtn = document.getElementById('prev-q-btn');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (quizSession.currentIndex > 0) {
          quizSession.currentIndex--;
          renderActiveQuiz(root);
        }
      });
    }

    const nextBtn = document.getElementById('next-q-btn');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (quizSession.currentIndex < total - 1) {
          quizSession.currentIndex++;
          renderActiveQuiz(root);
        }
      });
    }

    const finishBtn = document.getElementById('finish-q-btn');
    if (finishBtn) {
      finishBtn.addEventListener('click', () => finishQuizSession(false));
    }

    document.getElementById('submit-all-btn').addEventListener('click', () => {
      if (!isPractice && answeredTotal < total) {
        const ok = window.confirm(`คุณยังทำข้อสอบไม่ครบ (เหลืออีก ${total - answeredTotal} ข้อ) ต้องการส่งกระดาษคำตอบเลยหรือไม่?`);
        if (!ok) return;
      }
      finishQuizSession(false);
    });

    document.getElementById('quit-quiz-btn').addEventListener('click', () => {
      if (
        !isPractice &&
        !window.confirm('ยืนยันการออกจากการสอบจำลองหรือไม่? (ระบบจะยกเลิกการสอบรอบนี้)')
      ) {
        return;
      }
      stopTimer();
      quizSession = null;
      render();
    });

    root.querySelectorAll('[data-jump-idx]').forEach((dot) => {
      dot.addEventListener('click', () => {
        quizSession.currentIndex = Number(dot.getAttribute('data-jump-idx'));
        renderActiveQuiz(root);
      });
    });
  }

  function renderQuizResults(root) {
    const total = quizSession.questions.length;
    let right = 0;
    const missedIds = [];
    const byUnit = new Map();

    quizSession.questions.forEach((q, idx) => {
      const ans = quizSession.answers[idx];
      const isCorrect = ans === q.answer;
      if (isCorrect) right++;
      else missedIds.push(q.id);

      if (!byUnit.has(q.unitNumber)) {
        byUnit.set(q.unitNumber, { number: q.unitNumber, title: q.unitTitle, right: 0, total: 0 });
      }
      const b = byUnit.get(q.unitNumber);
      b.total++;
      if (isCorrect) b.right++;
    });

    const pct = Math.round((right / total) * 100);
    let gradeMsg = 'ควรทบทวนหน้าสรุปและลองฝึกข้อที่ผิดซ้ำอีกครั้ง';
    if (pct >= 80) gradeMsg = '🏆 ยอดเยี่ยมระดับเกียรตินิยม (H)! แม่นยำพร้อมลงสนามสอบจริง';
    else if (pct >= 60) gradeMsg = '✅ ผ่านเกณฑ์มาตรฐาน มสธ. (S)! เก็บตกข้อที่พลาดอีกนิดคะแนนพุ่งแน่นอน';

    const breakdownHtml = Array.from(byUnit.values())
      .sort((a, b) => a.number - b.number)
      .map((b) => {
        const upct = Math.round((b.right / b.total) * 100);
        return `
          <div class="breakdown-item">
            <div style="display:flex;justify-content:space-between;font-weight:700;margin-bottom:0.3rem;">
              <span>หน่วยที่ ${b.number}</span>
              <span style="color:${upct >= 60 ? 'var(--success)' : 'var(--danger)'}">${b.right}/${b.total} (${upct}%)</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${upct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');

    const reviewCardsHtml = quizSession.questions
      .map((q, idx) => {
        const userAns = quizSession.answers[idx];
        const isCorrect = userAns === q.answer;
        return `
          <div class="question-card" style="margin-bottom:1rem;border-left:5px solid ${isCorrect ? 'var(--success)' : 'var(--danger)'};">
            <div class="q-topbar">
              <div class="q-meta-tags">
                <span style="font-weight:800;">ข้อ ${idx + 1}</span>
                <span class="q-unit-tag">หน่วยที่ ${q.unitNumber}</span>
                <span class="q-topic-tag">${escapeHtml(q.topic)}</span>
              </div>
              <span style="font-weight:800;color:${isCorrect ? 'var(--success)' : 'var(--danger)'};">
                ${isCorrect ? '✅ ตอบถูก' : userAns === undefined ? '⚪ ไม่ได้ตอบ' : `❌ ตอบข้อ ${CHOICE_LETTERS[userAns]}`}
              </span>
            </div>
            <div class="q-prompt" style="font-size:1.05rem;">${escapeHtml(q.prompt)}</div>
            <div class="choices-list" style="margin-bottom:0.9rem;">
              ${q.choices
                .map((c, cIdx) => {
                  let cls = 'choice-btn';
                  if (cIdx === q.answer) cls += ' correct';
                  else if (cIdx === userAns && userAns !== q.answer) cls += ' wrong';
                  return `
                    <div class="${cls}" style="cursor:default;padding:0.65rem 0.95rem;">
                      <span class="choice-letter">${CHOICE_LETTERS[cIdx]}</span>
                      <span>${escapeHtml(c)}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
            <div class="exp-detail"><strong>เฉลยละเอียด:</strong> ${escapeHtml(q.explanation)}</div>
            <div class="memory-trick-card">
              <strong>⚡ เทคนิคจำง่าย</strong>
              ${escapeHtml(q.memoryTrick)}
            </div>
          </div>
        `;
      })
      .join('');

    root.innerHTML = `
      <div class="result-banner">
        <div class="score-circle">
          <span class="big-pct">${pct}%</span>
          <small style="font-weight:700;color:var(--text-secondary);">${right} / ${total} ข้อ</small>
        </div>
        <h2 style="font-size:1.45rem;font-weight:800;margin-bottom:0.35rem;">${escapeHtml(quizSession.title)}</h2>
        <p style="color:var(--text-secondary);font-weight:600;margin-bottom:0.35rem;">${gradeMsg}</p>
        <p style="font-size:0.88rem;color:var(--text-muted);">ใช้เวลาทำทั้งหมด ${formatTime(quizSession.elapsedSeconds || 0)} นาที</p>

        <div class="unit-breakdown-grid">${breakdownHtml}</div>

        <div style="display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;margin-top:1.5rem;">
          ${
            missedIds.length > 0
              ? `<button class="btn btn-accent" id="retry-missed-btn">🎯 แก้มือเฉพาะข้อที่ผิด (${missedIds.length} ข้อ)</button>`
              : ''
          }
          <button class="btn btn-primary" id="new-round-btn">🔄 ตั้งค่าทำชุดใหม่</button>
          <button class="btn btn-outline" id="back-home-btn">🏠 กลับหน้าหลัก</button>
        </div>
      </div>

      <div class="section-header">
        <h3 class="section-title">📝 เฉลยละเอียดและเทคนิคช่วยจำครบทุกข้อ</h3>
      </div>
      ${reviewCardsHtml}
    `;

    const retryBtn = document.getElementById('retry-missed-btn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        startPracticeQuiz('all', 'all', true, missedIds);
      });
    }

    document.getElementById('new-round-btn').addEventListener('click', () => {
      const mode = quizSession.mode;
      quizSession = null;
      navigate(mode);
    });

    document.getElementById('back-home-btn').addEventListener('click', () => {
      quizSession = null;
      navigate('dashboard');
    });
  }

  // ==========================================================================
  // VIEW 6: MISTAKES & BOOKMARKS REVIEW (ทบทวนข้อที่ผิด / ติดดาว)
  // ==========================================================================
  function renderReview(root) {
    const wrongQuestions = appState.wrongIds.map((id) => allQuestionsMap.get(id)).filter(Boolean);
    const bookmarkedQuestions = appState.bookmarks.map((id) => allQuestionsMap.get(id)).filter(Boolean);
    const activeList = reviewTab === 'wrong' ? wrongQuestions : bookmarkedQuestions;

    const listHtml =
      activeList.length > 0
        ? activeList
            .map(
              (q, idx) => `
            <div class="question-card" style="margin-bottom:1rem;">
              <div class="q-topbar">
                <div class="q-meta-tags">
                  <span class="q-unit-tag">หน่วยที่ ${q.unitNumber}</span>
                  <span class="q-topic-tag">${escapeHtml(q.section)} • ${escapeHtml(q.topic)}</span>
                </div>
                <button class="bookmark-btn ${appState.bookmarks.includes(q.id) ? 'active' : ''}" data-rev-bookmark="${q.id}">
                  ${appState.bookmarks.includes(q.id) ? '⭐ ติดดาวไว้' : '☆ ติดดาว'}
                </button>
              </div>
              <div class="q-prompt" style="font-size:1.05rem;">${idx + 1}. ${escapeHtml(q.prompt)}</div>
              <div class="choice-btn correct" style="cursor:default;margin-bottom:0.85rem;">
                <span class="choice-letter">${CHOICE_LETTERS[q.answer]}</span>
                <span><strong>คำตอบที่ถูก:</strong> ${escapeHtml(q.choices[q.answer])}</span>
              </div>
              <div class="exp-detail"><strong>คำอธิบาย:</strong> ${escapeHtml(q.explanation)}</div>
              <div class="memory-trick-card">
                <strong>⚡ เทคนิคจำง่าย</strong>
                ${escapeHtml(q.memoryTrick)}
              </div>
            </div>
          `
            )
            .join('')
        : `
          <div class="empty-state">
            <h3 style="margin-bottom:0.4rem;">
              ${
                reviewTab === 'wrong'
                  ? '🎉 ยอดเยี่ยม! ตอนนี้ไม่มีข้อที่ค้างในรายการตอบผิดเลย'
                  : '☆ ยังไม่มีข้อสอบที่ติดดาวไว้'
              }
            </h3>
            <p>
              ${
                reviewTab === 'wrong'
                  ? 'เมื่อคุณตอบผิดในโหมดฝึกฝนหรือจำลองสอบ ระบบจะเก็บข้อนั้นมาไว้ที่นี่โดยอัตโนมัติ และจะนำออกเมื่อคุณกลับมาทำซ้ำจนถูก'
                  : 'คุณสามารถกดปุ่ม "☆ ติดดาวทบทวน" มุมขวาบนของโจทย์ข้อที่สำคัญเพื่อเก็บไว้อ่านทบทวนก่อนเข้าห้องสอบ'
              }
            </p>
          </div>
        `;

    root.innerHTML = `
      <div class="section-header" style="margin-top:0;">
        <h2 class="section-title">⭐ คลังทบทวนจุดอ่อน & ข้อสอบติดดาว</h2>
        ${
          activeList.length > 0
            ? `<button class="btn btn-accent" id="practice-review-list-btn">
                🎯 ทดสอบซ้ำเฉพาะชุดนี้ (${activeList.length} ข้อ)
              </button>`
            : ''
        }
      </div>

      <div class="chip-grid" style="margin-bottom:1.25rem;">
        <button class="chip-option ${reviewTab === 'wrong' ? 'selected' : ''}" data-rev-tab="wrong">
          ❌ ข้อที่เคยตอบผิด (${wrongQuestions.length})
        </button>
        <button class="chip-option ${reviewTab === 'bookmarks' ? 'selected' : ''}" data-rev-tab="bookmarks">
          ⭐ ข้อที่ติดดาวไว้ (${bookmarkedQuestions.length})
        </button>
      </div>

      ${listHtml}
    `;

    root.querySelectorAll('[data-rev-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        reviewTab = btn.getAttribute('data-rev-tab');
        renderReview(root);
      });
    });

    root.querySelectorAll('[data-rev-bookmark]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qid = btn.getAttribute('data-rev-bookmark');
        if (appState.bookmarks.includes(qid)) {
          appState.bookmarks = appState.bookmarks.filter((id) => id !== qid);
        } else {
          appState.bookmarks.push(qid);
        }
        saveState();
        renderReview(root);
      });
    });

    const practiceBtn = document.getElementById('practice-review-list-btn');
    if (practiceBtn) {
      practiceBtn.addEventListener('click', () => {
        startPracticeQuiz(
          'all',
          'all',
          true,
          activeList.map((q) => q.id)
        );
      });
    }
  }

  // ==========================================================================
  // MASTER RENDER & KEYBOARD SHORTCUTS
  // ==========================================================================
  function render() {
    const root = document.getElementById('app-root');
    if (!root) return;
    updateNavBadges();

    if (currentView === 'dashboard') {
      renderDashboard(root);
    } else if (currentView === 'summary') {
      renderSummary(root);
    } else if (currentView === 'flashcards') {
      renderFlashcards(root);
    } else if (currentView === 'practice') {
      if (quizSession && quizSession.mode === 'practice') {
        if (quizSession.finished) renderQuizResults(root);
        else renderActiveQuiz(root);
      } else {
        renderPracticeSetup(root);
      }
    } else if (currentView === 'exam') {
      if (quizSession && quizSession.mode === 'exam') {
        if (quizSession.finished) renderQuizResults(root);
        else renderActiveQuiz(root);
      } else {
        renderExamSetup(root);
      }
    } else if (currentView === 'review') {
      renderReview(root);
    }
  }

  function setupGlobalEvents() {
    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-view');
        // Clicking Practice or Exam tab resets finished session to setup
        if ((target === 'practice' || target === 'exam') && quizSession && quizSession.finished) {
          quizSession = null;
        }
        navigate(target);
      });
    });

    const brandEl = document.getElementById('brand-home');
    if (brandEl) {
      brandEl.addEventListener('click', () => navigate('dashboard'));
    }

    const themeBtn = document.getElementById('theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', toggleTheme);
    }

    // Keyboard Shortcuts for fast studying
    document.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) {
        return;
      }

      if (currentView === 'flashcards' && flashcardState.deck.length > 0) {
        if (e.code === 'Space') {
          e.preventDefault();
          flashcardState.flipped = !flashcardState.flipped;
          render();
        } else if (e.key === 'ArrowRight' && flashcardState.index < flashcardState.deck.length - 1) {
          flashcardState.index++;
          flashcardState.flipped = false;
          render();
        } else if (e.key === 'ArrowLeft' && flashcardState.index > 0) {
          flashcardState.index--;
          flashcardState.flipped = false;
          render();
        }
      } else if (
        (currentView === 'practice' || currentView === 'exam') &&
        quizSession &&
        !quizSession.finished
      ) {
        const num = Number(e.key);
        if (num >= 1 && num <= 5) {
          const idx = quizSession.currentIndex;
          const q = quizSession.questions[idx];
          if (quizSession.mode === 'practice' && quizSession.answers[idx] !== undefined) return;
          quizSession.answers[idx] = num - 1;
          if (quizSession.mode === 'practice') {
            recordQuestionResult(q.id, num - 1 === q.answer);
            saveState();
          }
          render();
        } else if (e.key === 'ArrowRight' && quizSession.currentIndex < quizSession.questions.length - 1) {
          quizSession.currentIndex++;
          render();
        } else if (e.key === 'ArrowLeft' && quizSession.currentIndex > 0) {
          quizSession.currentIndex--;
          render();
        }
      }
    });
  }

  // Initialize App
  document.addEventListener('DOMContentLoaded', () => {
    applyTheme();
    setupGlobalEvents();
    render();
  });
})();
