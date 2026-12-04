/**
 * Grace Time Tracker
 * Pool: 300 minutes (05:00:00 = 18,000 seconds) per 16th-to-15th cycle.
 * Daily cap: 60 minutes (3,600 seconds) and within +/- 1h punch bounds.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'grace_time_tracker_v1';
  const MAX_CYCLE_GRACE_SECONDS = 300 * 60; // 18,000 seconds (05:00:00)
  const MAX_DAILY_GRACE_SECONDS = 60 * 60;  // 3,600 seconds (60:00)

  const DEFAULT_SESSIONS = {
    fnStart: '10:15:00',
    fnEnd: '13:15:00',
    anStart: '14:00:00',
    anEnd: '17:15:00'
  };

  const DEFAULT_HOLIDAYS = [
    { date: '2026-12-25', name: 'Christmas' },
    { date: '2027-01-02', name: 'Mannam Jayanthi' },
    { date: '2027-01-26', name: 'Republic Day' },
    { date: '2027-03-06', name: 'Maha Sivarathri' },
    { date: '2027-03-10', name: 'Id-ul-Fitr (Ramzan)' },
    { date: '2027-03-25', name: 'Maundy Thursday' },
    { date: '2027-03-26', name: 'Good Friday' },
    { date: '2027-03-28', name: 'Easter' },
    { date: '2027-04-14', name: 'Dr. B.R. Ambedkar Jayanthi' },
    { date: '2027-04-15', name: 'Vishu' },
    { date: '2027-05-01', name: 'May Day' },
    { date: '2027-05-17', name: "Id-ul-Ad'ha (Bakrid)" },
    { date: '2027-06-15', name: 'Muharram' },
    { date: '2027-08-02', name: 'Karkadaka Vavu' },
    { date: '2027-08-14', name: 'Milad-i-Sherif' },
    { date: '2027-08-15', name: 'Independence Day' },
    { date: '2027-08-24', name: 'Sreekrishna Jayanthi' },
    { date: '2027-08-28', name: 'Ayyan Kali Jayanthi' },
    { date: '2027-09-11', name: 'First Onam' },
    { date: '2027-09-12', name: 'Thiruvonam' },
    { date: '2027-09-13', name: 'Third Onam' },
    { date: '2027-09-14', name: 'Fourth Onam' },
    { date: '2027-09-15', name: 'Sree Narayana Guru Jayanthi' },
    { date: '2027-09-22', name: 'Sree Narayana Guru Samadhi' },
    { date: '2027-10-02', name: 'Gandhi Jayanthi' },
    { date: '2027-10-09', name: 'Mahanavami' },
    { date: '2027-10-10', name: 'Vijayadasami' },
    { date: '2027-10-28', name: 'Deepavali' },
    { date: '2027-12-25', name: 'Christmas' }
  ];

  // ==========================================================================
  // TIME & GRACE CALCULATION ENGINE
  // ==========================================================================
  const TimeEngine = {
    timeStrToSec(str) {
      if (!str) return null;
      const parts = String(str).trim().split(':').map(Number);
      if (parts.some(isNaN)) return null;
      return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
    },

    secToTimeStr(totalSec, includeSeconds = true) {
      if (totalSec === null || isNaN(totalSec)) return '--:--:--';
      const abs = Math.abs(Math.round(totalSec));
      const h = Math.floor(abs / 3600);
      const m = Math.floor((abs % 3600) / 60);
      const s = abs % 60;
      const pad = (n) => String(n).padStart(2, '0');
      return includeSeconds ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}`;
    },

    secToMMSS(totalSec) {
      if (totalSec === null || isNaN(totalSec)) return '00:00';
      const abs = Math.abs(Math.round(totalSec));
      const m = Math.floor(abs / 60);
      const s = abs % 60;
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    },

    secToHumanMinSec(totalSec) {
      const abs = Math.max(0, Math.round(totalSec || 0));
      const m = Math.floor(abs / 60);
      const s = abs % 60;
      return `${m}m ${String(s).padStart(2, '0')}s`;
    },

    getAnchorDate() {
      return new Date();
    },

    formatDateISO(d) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    },

    formatDateShort(iso) {
      if (!iso) return '';
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const mon = dt.toLocaleDateString('en-US', { month: 'short' });
      return `${String(d).padStart(2, '0')} ${mon}`;
    },

    isSecondSaturday(y, m, d) {
      const dt = new Date(y, m, d);
      if (dt.getDay() !== 6) return false;
      return d >= 8 && d <= 14;
    },

    isSunday(y, m, d) {
      return new Date(y, m, d).getDay() === 0;
    },

    /**
     * Active billing cycle runs 16th of a month through 15th of next month.
     * - On 16th..end of current month: cycle is [curMonth 16 .. nextMonth 15],
     *   and allowed upload/entry window is [curMonth 16 .. curMonth lastDay].
     * - On 1st..15th of current month: cycle is [prevMonth 16 .. curMonth 15],
     *   and allowed upload/entry window is [prevMonth 16 .. curMonth 15].
     */
    getActiveCycle(anchorDate = this.getAnchorDate()) {
      const y = anchorDate.getFullYear();
      const m = anchorDate.getMonth();
      const d = anchorDate.getDate();

      if (d >= 16) {
        const startDt = new Date(y, m, 16);
        const endDt = new Date(y, m + 1, 15);
        const lastDay = new Date(y, m + 1, 0).getDate();
        const allowedEndDt = new Date(y, m, lastDay);

        return {
          cycleStart: this.formatDateISO(startDt),
          cycleEnd: this.formatDateISO(endDt),
          allowedStart: this.formatDateISO(startDt),
          allowedEnd: this.formatDateISO(allowedEndDt),
          isTwoMonthPhase: false,
          allowedMonths: [{ year: y, month: m + 1 }],
          startDt,
          endDt
        };
      }

      const startDt = new Date(y, m - 1, 16);
      const endDt = new Date(y, m, 15);
      return {
        cycleStart: this.formatDateISO(startDt),
        cycleEnd: this.formatDateISO(endDt),
        allowedStart: this.formatDateISO(startDt),
        allowedEnd: this.formatDateISO(endDt),
        isTwoMonthPhase: true,
        allowedMonths: [
          { year: startDt.getFullYear(), month: startDt.getMonth() + 1 },
          { year: y, month: m + 1 }
        ],
        startDt,
        endDt
      };
    },

    isDateInCycle(dateISO, cycle = this.getActiveCycle()) {
      return Boolean(dateISO && dateISO >= cycle.cycleStart && dateISO <= cycle.cycleEnd);
    },

    isDateAllowed(dateISO, cycle = this.getActiveCycle()) {
      return Boolean(dateISO && dateISO >= cycle.allowedStart && dateISO <= cycle.allowedEnd);
    },

    // Determine whether punches correspond to Forenoon or Afternoon session
    identifyPresentSession(inTime, outTime) {
      const inSec = this.timeStrToSec(inTime);
      if (inSec !== null && inSec >= 45000) return 'AN'; // >= 12:30:00 => Afternoon present
      return 'FN';
    },

    evaluateDailyGrace(record, sessions = DEFAULT_SESSIONS, isHoliday = false) {
      if (isHoliday || record.status === 'PH') {
        return {
          kind: 'holiday',
          presentSession: null,
          lateSec: 0,
          earlySec: 0,
          totalGraceSec: 0,
          exceededDaily: false,
          isSinglePunch: false
        };
      }

      const isFullOD = record.status === 'OD' && record.duration !== 'FN' && record.duration !== 'AN';
      const isFullLeave = record.status === 'CL' && record.duration !== 'FN' && record.duration !== 'AN';
      const isCoff = record.status === 'COFF';

      if (isFullOD || isFullLeave || isCoff) {
        return {
          kind: isCoff ? 'coff_full' : (isFullOD ? 'od_full' : 'leave_full'),
          presentSession: null,
          lateSec: 0,
          earlySec: 0,
          totalGraceSec: 0,
          exceededDaily: false,
          isSinglePunch: false
        };
      }

      const hasIn = Boolean(record.inTime && record.inTime !== '--');
      const hasOut = Boolean(record.outTime && record.outTime !== '--');

      if (!hasIn && !hasOut) {
        if (record.status === 'A') {
          return { kind: 'absent_full', presentSession: null, lateSec: 0, earlySec: 0, totalGraceSec: 0, exceededDaily: false, isSinglePunch: false };
        }
        if (record.status === 'OD_HALF' || record.status === 'OD') {
          return { kind: 'od_full', presentSession: null, lateSec: 0, earlySec: 0, totalGraceSec: 0, exceededDaily: false, isSinglePunch: false };
        }
        if (record.status === 'CL_HALF' || record.status === 'CL') {
          return { kind: 'leave_full', presentSession: null, lateSec: 0, earlySec: 0, totalGraceSec: 0, exceededDaily: false, isSinglePunch: false };
        }
        return { kind: 'no_punch', presentSession: null, lateSec: 0, earlySec: 0, totalGraceSec: 0, exceededDaily: false, isSinglePunch: false };
      }

      // Single-punch day (including Absent 'A' with 1 punch): exclude from grace deduction
      if (hasIn !== hasOut) {
        return {
          kind: 'single_punch',
          presentSession: null,
          lateSec: 0,
          earlySec: 0,
          totalGraceSec: 0,
          exceededDaily: false,
          isSinglePunch: true
        };
      }

      if (record.status === 'A') {
        return {
          kind: 'absent_full',
          presentSession: null,
          lateSec: 0,
          earlySec: 0,
          totalGraceSec: 0,
          exceededDaily: false,
          isSinglePunch: false
        };
      }

      const inSec = this.timeStrToSec(record.inTime);
      const outSec = this.timeStrToSec(record.outTime);
      if (inSec === null || outSec === null || inSec >= outSec) {
        return {
          kind: 'invalid',
          presentSession: null,
          lateSec: 0,
          earlySec: 0,
          totalGraceSec: 0,
          exceededDaily: false,
          isSinglePunch: false
        };
      }

      // Determine expected In / Out session
      const fnStartSec = this.timeStrToSec(sessions.fnStart || DEFAULT_SESSIONS.fnStart);
      const fnEndSec = this.timeStrToSec(sessions.fnEnd || DEFAULT_SESSIONS.fnEnd);
      const anStartSec = this.timeStrToSec(sessions.anStart || DEFAULT_SESSIONS.anStart);
      const anEndSec = this.timeStrToSec(sessions.anEnd || DEFAULT_SESSIONS.anEnd);

      const isHalfStatus =
        record.status === 'CL_HALF' ||
        record.status === 'OD_HALF' ||
        ((record.status === 'CL' || record.status === 'OD') && (record.duration === 'FN' || record.duration === 'AN'));

      let presentSession = 'FULL';
      let autoDetectedHalf = false;
      if (isHalfStatus) {
        if (record.duration === 'AN') {
          // Half-Day AN Leave/OD -> Forenoon Present
          presentSession = 'FN';
        } else if (record.duration === 'FN') {
          // Half-Day FN Leave/OD -> Afternoon Present
          presentSession = 'AN';
        } else {
          presentSession = this.identifyPresentSession(record.inTime, record.outTime);
        }
      } else if (record.status === 'P') {
        // Infer half-day session from punch timings when SPARK/manual marks status as Present
        const anInThreshold = Math.max(fnStartSec + MAX_DAILY_GRACE_SECONDS + 1, fnEndSec - 2700);
        const fnOutThreshold = Math.min(anEndSec - MAX_DAILY_GRACE_SECONDS - 1, anStartSec + 1800);
        if (inSec >= anInThreshold) {
          presentSession = 'AN'; // Afternoon Present (Half-Day FN Leave)
          autoDetectedHalf = true;
        } else if (outSec <= fnOutThreshold) {
          presentSession = 'FN'; // Forenoon Present (Half-Day AN Leave)
          autoDetectedHalf = true;
        }
      }

      let expectedIn = fnStartSec;
      let expectedOut = anEndSec;
      if (presentSession === 'FN') {
        expectedIn = fnStartSec;
        expectedOut = fnEndSec;
      } else if (presentSession === 'AN') {
        expectedIn = anStartSec;
        expectedOut = anEndSec;
      }

      const latestIn = expectedIn + MAX_DAILY_GRACE_SECONDS;
      const earliestOut = expectedOut - MAX_DAILY_GRACE_SECONDS;

      const lateSec = Math.max(0, inSec - expectedIn);
      const earlySec = Math.max(0, expectedOut - outSec);
      const totalGraceSec = lateSec + earlySec;

      const withinInBound = inSec <= latestIn;
      const withinOutBound = outSec >= earliestOut;
      const withinDailyLimit = totalGraceSec <= MAX_DAILY_GRACE_SECONDS;
      const exceededDaily = !(withinInBound && withinOutBound && withinDailyLimit);

      return {
        kind: 'working',
        presentSession,
        autoDetectedHalf,
        lateSec,
        earlySec,
        totalGraceSec,
        exceededDaily,
        withinInBound,
        withinOutBound,
        isSinglePunch: false
      };
    },

    evaluateCycle(records, sessions = DEFAULT_SESSIONS, getHolidayNameFn = () => null) {
      const sorted = [...(records || [])].sort((a, b) => a.date.localeCompare(b.date));
      let remainingSec = MAX_CYCLE_GRACE_SECONDS;
      let usedSec = 0;
      const resultsMap = new Map();

      for (const r of sorted) {
        const holName = getHolidayNameFn(r.date);
        const daily = this.evaluateDailyGrace(r, sessions, !!holName);
        let deductedSec = 0;
        let tag = daily.kind;

        if (daily.kind === 'working') {
          if (daily.exceededDaily) {
            deductedSec = 0;
            tag = 'leave_over_60';
          } else if (daily.totalGraceSec > 0 && daily.totalGraceSec > remainingSec) {
            deductedSec = 0;
            tag = 'leave_pool_exceeded';
          } else {
            deductedSec = daily.totalGraceSec;
            remainingSec -= deductedSec;
            usedSec += deductedSec;
            tag = deductedSec > 0 ? 'grace_used' : 'on_time';
          }
        }

        resultsMap.set(r.date, {
          ...daily,
          deductedSec,
          tag,
          holName,
          remainingAfterSec: remainingSec
        });
      }

      return {
        resultsMap,
        usedSec,
        remainingSec,
        isExhausted: remainingSec === 0
      };
    }
  };

  // ==========================================================================
  // STORAGE (Automatic pruning outside active 16th-15th cycle)
  // ==========================================================================
  const Storage = {
    load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;

        const parsed = JSON.parse(raw);
        if (!parsed) return null;

        const cycle = TimeEngine.getActiveCycle();
        if (Array.isArray(parsed.records)) {
          const seenDates = new Set();
          parsed.records = parsed.records
            .filter((r) => r && r.date && TimeEngine.isDateInCycle(r.date, cycle))
            .map((r) => ({ ...r, id: `rec-${r.date.replace(/-/g, '')}` }))
            .filter((r) => {
              if (seenDates.has(r.date)) return false;
              seenDates.add(r.date);
              return true;
            });
        } else {
          parsed.records = [];
        }

        if (Array.isArray(parsed.excludedDates)) {
          parsed.excludedDates = parsed.excludedDates.filter((d) => TimeEngine.isDateInCycle(d, cycle));
        } else {
          parsed.excludedDates = [];
        }

        if (!parsed.sessions) {
          parsed.sessions = { ...DEFAULT_SESSIONS };
        } else {
          parsed.sessions = {
            fnStart: parsed.sessions.fnStart || DEFAULT_SESSIONS.fnStart,
            fnEnd: parsed.sessions.fnEnd || DEFAULT_SESSIONS.fnEnd,
            anStart: parsed.sessions.anStart || DEFAULT_SESSIONS.anStart,
            anEnd: parsed.sessions.anEnd || DEFAULT_SESSIONS.anEnd
          };
        }

        if (!Array.isArray(parsed.holidays) || parsed.holidays.length === 0) {
          parsed.holidays = [...DEFAULT_HOLIDAYS];
        }

        if (!parsed.fontSize) {
          parsed.fontSize = 'default';
        }

        this.save(parsed);
        return parsed;
      } catch (e) {
        console.error('Storage load error:', e);
        return null;
      }
    },

    save(data) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch (e) {
        console.error('Storage save error:', e);
      }
    },

    initDefault(name = '') {
      const data = {
        name,
        sessions: { ...DEFAULT_SESSIONS },
        holidays: [...DEFAULT_HOLIDAYS],
        records: [],
        excludedDates: [],
        fontSize: 'default'
      };
      this.save(data);
      return data;
    }
  };

  // ==========================================================================
  // SPARK ATTENDANCE PARSER (PDF, IMAGE OCR, EXCEL, CSV, TABLE TEXT)
  // ==========================================================================
  const SparkParser = {
    parseDateToISO(str) {
      if (!str) return null;
      str = String(str).trim();

      const m1 = str.match(/(?:\[|\()?(\d{1,2})[\/\-\.\|](\d{1,2})[\/\-\.\|](\d{4})(?:\]|\))?/);
      if (m1) {
        const d = m1[1].padStart(2, '0');
        const m = m1[2].padStart(2, '0');
        const y = m1[3];
        if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
          return `${y}-${m}-${d}`;
        }
      }

      const m2 = str.match(/\b(\d{4})[\/\-\.\|](\d{1,2})[\/\-\.\|](\d{1,2})\b/);
      if (m2) {
        const y = m2[1];
        const m = m2[2].padStart(2, '0');
        const d = m2[3].padStart(2, '0');
        if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
          return `${y}-${m}-${d}`;
        }
      }

      return null;
    },

    cleanTime(str) {
      if (!str) return '';
      str = String(str).trim();
      const m = str.match(/\b([01]?\d|2[0-3])[\:\.\;\-]([0-5]\d)(?:[\:\.\;\-]([0-5]\d))?\b/);
      if (m) {
        const h = m[1].padStart(2, '0');
        const min = m[2].padStart(2, '0');
        const s = m[3] ? m[3].padStart(2, '0') : '00';
        return `${h}:${min}:${s}`;
      }
      return '';
    },

    classifyRowStatus(rawHint, inTime, outTime) {
      const hint = String(rawHint || '').trim();
      const strippedHint = hint.replace(/\s+\d{1,2}[:.;-]\d{2}(?:[:.;-]\d{2})?\s*$/, '').trim();
      const endTokenMatch = strippedHint.match(/(?:^|\s)(PH|OD|COFF|CL|EL|SL|HPL|HD|L|H|A|P)\s*$/i);
      const endCode = endTokenMatch ? endTokenMatch[1].toUpperCase() : '';

      let status = 'P';
      let duration = 'FULL';

      if (endCode === 'PH' || /\b(PH|Public\s*Holiday|Holiday)\b/i.test(hint)) {
        status = 'PH';
      } else if (endCode === 'COFF' || /\b(COFF|Comp[- ]?Off)\b/i.test(hint)) {
        status = 'COFF';
      } else if (endCode === 'OD' || /\bOD\b/i.test(hint)) {
        if (/\b(FN|Forenoon)\b/i.test(hint)) {
          status = 'OD_HALF';
          duration = 'FN';
        } else if (/\b(AN|Afternoon)\b/i.test(hint)) {
          status = 'OD_HALF';
          duration = 'AN';
        } else if (inTime && outTime) {
          status = 'OD_HALF';
          duration = TimeEngine.identifyPresentSession(inTime, outTime) === 'AN' ? 'FN' : 'AN';
        } else {
          status = 'OD';
        }
      } else if (endCode === 'H' || endCode === 'HD' || /\bHD\b/i.test(hint)) {
        if (/\b(FN|Forenoon)\b/i.test(hint)) {
          status = 'CL_HALF';
          duration = 'FN';
        } else if (/\b(AN|Afternoon)\b/i.test(hint)) {
          status = 'CL_HALF';
          duration = 'AN';
        } else if (inTime && outTime) {
          status = 'CL_HALF';
          duration = TimeEngine.identifyPresentSession(inTime, outTime) === 'AN' ? 'FN' : 'AN';
        } else {
          status = 'CL_HALF';
          duration = 'AN';
        }
      } else if (endCode === 'L' || ['CL', 'EL', 'SL', 'HPL'].includes(endCode) || /\b(CL|EL|SL|HPL|Leave)\b/i.test(hint)) {
        if (/\b(FN|Forenoon)\b/i.test(hint)) {
          status = 'CL_HALF';
          duration = 'FN';
        } else if (/\b(AN|Afternoon)\b/i.test(hint)) {
          status = 'CL_HALF';
          duration = 'AN';
        } else if (inTime && outTime) {
          status = 'CL_HALF';
          duration = TimeEngine.identifyPresentSession(inTime, outTime) === 'AN' ? 'FN' : 'AN';
        } else {
          status = 'CL';
        }
      } else if (endCode === 'A' || /\bAbsent\b/i.test(hint)) {
        status = 'A';
      }

      return { status, duration };
    },

    parseText(text, cycle = TimeEngine.getActiveCycle()) {
      if (!text) return [];
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const rows = [];
      let otherMonthCount = 0;
      let otherMonthHeader = false;

      const monthNames = [
        'january', 'february', 'march', 'april', 'may', 'june',
        'july', 'august', 'september', 'october', 'november', 'december'
      ];

      for (const line of lines) {
        if (/attendance report for the month/i.test(line)) {
          const lowerLine = line.toLowerCase();
          const yearMatch = lowerLine.match(/\b(20\d{2})\b/);
          const foundMonthIdx = monthNames.findIndex((mName) => new RegExp(`\\b${mName}\\b`).test(lowerLine));
          if (foundMonthIdx !== -1 || yearMatch) {
            const hMonth = foundMonthIdx !== -1 ? foundMonthIdx + 1 : null;
            const hYear = yearMatch ? Number(yearMatch[1]) : null;
            const matchesAllowedMonth = cycle.allowedMonths.some((am) => {
              const monthOk = hMonth === null || am.month === hMonth;
              const yearOk = hYear === null || am.year === hYear;
              return monthOk && yearOk;
            });
            if (!matchesAllowedMonth) {
              otherMonthHeader = true;
            }
          }
          continue;
        }

        // Ignore report metadata and header lines
        if (
          /generated by|report is generated|report.*generation/i.test(line) ||
          /with PEN\b/i.test(line) ||
          /SPARK database/i.test(line) ||
          /regional design office/i.test(line) ||
          /designation\s*:/i.test(line) ||
          /name\s*:/i.test(line) ||
          /current grace time balance/i.test(line) ||
          /generate attendance report/i.test(line) ||
          (/date/i.test(line) && (/in\s*time|punch/i.test(line) || /status/i.test(line) || /sl\.?\s*no/i.test(line)))
        ) {
          continue;
        }

        const dateISO = this.parseDateToISO(line);
        if (!dateISO) continue;

        if (!TimeEngine.isDateAllowed(dateISO, cycle)) {
          otherMonthCount++;
          continue;
        }

        const times = [];
        const timeMatches = line.matchAll(/\b([01]?\d|2[0-3])[\:\.\;\-]([0-5]\d)(?:[\:\.\;\-]([0-5]\d))?\b/g);
        for (const tm of timeMatches) {
          const t = this.cleanTime(tm[0]);
          if (t) times.push(t);
        }

        const inTime = times[0] || '';
        const outTime = times[1] || '';
        const { status, duration } = this.classifyRowStatus(line, inTime, outTime);

        rows.push({
          date: dateISO,
          inTime,
          outTime,
          status,
          duration,
          rawLine: line
        });
      }

      rows.otherMonthCount = otherMonthCount;
      rows.otherMonthHeader = otherMonthHeader;
      return rows;
    },

    parseSheet(arrayBufferOrBinary, cycle = TimeEngine.getActiveCycle()) {
      if (typeof XLSX === 'undefined') {
        throw new Error('SheetJS (XLSX) library is not loaded');
      }

      const workbook = XLSX.read(arrayBufferOrBinary, { type: 'binary', cellDates: true });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: false, dateNF: 'dd/mm/yyyy' });

      if (!jsonData || jsonData.length === 0) return [];

      let colDate = -1;
      let colIn = -1;
      let colOut = -1;
      let colStatus = -1;
      let colRemarks = -1;
      let dataStartRow = 0;

      for (let r = 0; r < Math.min(jsonData.length, 10); r++) {
        const row = jsonData[r];
        if (!Array.isArray(row)) continue;

        for (let c = 0; c < row.length; c++) {
          const val = String(row[c] || '').toLowerCase().trim();
          if (val === 'date' || val.includes('date')) colDate = c;
          if (val.includes('in time') || val.includes('in_time') || val.includes('punch in') || val === 'in') colIn = c;
          if (val.includes('out time') || val.includes('out_time') || val.includes('punch out') || val === 'out') colOut = c;
          if (val === 'status') colStatus = c;
          if (val.includes('remark') || val.includes('session') || val.includes('duration')) colRemarks = c;
        }

        if (colDate !== -1 && (colIn !== -1 || colOut !== -1 || colStatus !== -1)) {
          dataStartRow = r + 1;
          break;
        }
      }

      if (colDate === -1) {
        colDate = 0;
        colIn = 1;
        colOut = 3;
        colStatus = 5;
        dataStartRow = 1;
      }

      const rows = [];
      let otherMonthCount = 0;

      for (let r = dataStartRow; r < jsonData.length; r++) {
        const row = jsonData[r];
        if (!Array.isArray(row) || row.length === 0) continue;

        const dateISO = this.parseDateToISO(row[colDate]);
        if (!dateISO) continue;

        if (!TimeEngine.isDateAllowed(dateISO, cycle)) {
          otherMonthCount++;
          continue;
        }

        const inTime = this.cleanTime(row[colIn]);
        const outTime = this.cleanTime(row[colOut]);
        const statusRaw = `${row[colStatus] || ''} ${colRemarks !== -1 ? (row[colRemarks] || '') : ''}`.trim();
        const { status, duration } = this.classifyRowStatus(statusRaw, inTime, outTime);

        rows.push({
          date: dateISO,
          inTime,
          outTime,
          status,
          duration
        });
      }

      rows.otherMonthCount = otherMonthCount;
      return rows;
    },

    async parsePdf(arrayBuffer, cycle = TimeEngine.getActiveCycle()) {
      if (typeof pdfjsLib === 'undefined') {
        throw new Error('PDF.js library is not loaded');
      }

      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
      const pdf = await loadingTask.promise;
      const textLines = [];

      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const rowMap = new Map();

        content.items.forEach((item) => {
          const y = Math.round(item.transform[5]);
          if (!rowMap.has(y)) rowMap.set(y, []);
          rowMap.get(y).push({ x: item.transform[4], str: item.str });
        });

        const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
        sortedYs.forEach((y) => {
          const rowItems = rowMap.get(y).sort((a, b) => a.x - b.x);
          const lineStr = rowItems.map((it) => it.str).join(' ').trim();
          if (lineStr) textLines.push(lineStr);
        });
      }

      return this.parseText(textLines.join('\n'), cycle);
    },

    async parseImage(fileOrDataUrl, progressCb, cycle = TimeEngine.getActiveCycle()) {
      if (typeof Tesseract === 'undefined') {
        throw new Error('Tesseract OCR library is not available');
      }

      let processedUrl = fileOrDataUrl;
      try {
        processedUrl = await this.preprocessImage(fileOrDataUrl);
      } catch (e) {
        console.warn('Canvas pre-processing fallback to raw image:', e);
      }

      const worker = await Tesseract.createWorker('eng', 1, {
        logger: (m) => {
          if (progressCb && m.status === 'recognizing text' && m.progress) {
            progressCb(Math.round(m.progress * 100));
          }
        }
      });

      const ret = await worker.recognize(processedUrl);
      await worker.terminate();
      return this.parseText(ret.data.text, cycle);
    },

    preprocessImage(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');

          let cropX = 0;
          let cropY = 0;
          let cropW = img.width;
          let cropH = img.height;

          // Auto-crop left calendar on wide SPARK desktop screenshots
          if (img.width >= 680 && img.width / img.height > 1.3) {
            cropX = Math.floor(img.width * 0.16);
            cropY = Math.floor(img.height * 0.12);
            cropW = Math.floor(img.width * 0.82);
            cropH = Math.floor(img.height * 0.72);
          }

          const scale = (cropW < 1000) ? 2.5 : 2.0;
          canvas.width = Math.floor(cropW * scale);
          canvas.height = Math.floor(cropH * scale);

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);

          try {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
              const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              const v = lum < 140 ? 0 : 255;
              d[i] = v;
              d[i + 1] = v;
              d[i + 2] = v;
            }
            ctx.putImageData(imgData, 0, 0);
          } catch (e) {
            console.warn('Canvas pixel manipulation skipped:', e);
          }

          resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = reject;
        img.src = src;
      });
    }
  };

  // ==========================================================================
  // APP CONTROLLER
  // ==========================================================================
  class AppController {
    constructor() {
      this.data = Storage.load();
      this.editingRecordId = null;
      this.isEditingHolidays = false;

      this.initElements();
      this.bindEvents();

      this.applyFontSize(this.data && this.data.fontSize ? this.data.fontSize : 'default');

      if (!this.data || !this.data.name) {
        this.openOnboarding();
      } else {
        this.renderAll();
      }
    }

    initElements() {
      // Home elements
      this.displayUserName = document.getElementById('displayUserName');
      this.heroExhaustedState = document.getElementById('heroExhaustedState');
      this.exhaustedCycleInfo = document.getElementById('exhaustedCycleInfo');
      this.valExhaustedUsedSummary = document.getElementById('valExhaustedUsedSummary');

      this.heroCountdownState = document.getElementById('heroCountdownState');
      this.valHours = document.getElementById('valHours');
      this.valMinutes = document.getElementById('valMinutes');
      this.valSeconds = document.getElementById('valSeconds');
      this.valTotalMinutes = document.getElementById('valTotalMinutes');
      this.valUsedSummary = document.getElementById('valUsedSummary');
      this.valDaysRemaining = document.getElementById('valDaysRemaining');
      this.valDaysWord = document.getElementById('valDaysWord');
      this.valGracePerDay = document.getElementById('valGracePerDay');
      this.valTargetDesc = document.getElementById('valTargetDesc');
      this.btnSparkleAction = document.getElementById('btnSparkleAction');
      this.btnHomeUpload = document.getElementById('btnHomeUpload');

      // Navigation
      this.navButtons = document.querySelectorAll('.nav-btn');
      this.viewPanels = document.querySelectorAll('.view-panel');

      // Log elements
      this.logCycleLabel = document.getElementById('logCycleLabel');
      this.btnLogNewPunch = document.getElementById('btnLogNewPunch');
      this.logTableBody = document.getElementById('logTableBody');

      // Settings elements
      this.fontSizeButtons = document.querySelectorAll('.btn-size-pill');
      this.inputSettingsName = document.getElementById('inputSettingsName');
      this.btnSaveName = document.getElementById('btnSaveName');
      this.cfgFnStart = document.getElementById('cfgFnStart');
      this.cfgFnEnd = document.getElementById('cfgFnEnd');
      this.cfgAnStart = document.getElementById('cfgAnStart');
      this.cfgAnEnd = document.getElementById('cfgAnEnd');
      this.btnSaveShiftTimes = document.getElementById('btnSaveShiftTimes');
      this.newHolidayDate = document.getElementById('newHolidayDate');
      this.newHolidayName = document.getElementById('newHolidayName');
      this.btnAddHoliday = document.getElementById('btnAddHoliday');
      this.holidaysListContainer = document.getElementById('holidaysListContainer');
      this.btnOpenBulkHolidays = document.getElementById('btnOpenBulkHolidays');
      this.btnToggleEditHolidays = document.getElementById('btnToggleEditHolidays');
      this.addHolidayRow = document.getElementById('addHolidayRow');

      // Modals
      this.modalNameOnboarding = document.getElementById('modalNameOnboarding');
      this.formOnboarding = document.getElementById('formOnboarding');
      this.onboardingInputName = document.getElementById('onboardingInputName');

      this.modalPunch = document.getElementById('modalPunch');
      this.modalPunchTitle = document.getElementById('modalPunchTitle');
      this.btnClosePunchModal = document.getElementById('btnClosePunchModal');
      this.formPunch = document.getElementById('formPunch');
      this.modalTopRow = document.getElementById('modalTopRow');
      this.colTimeSession = document.getElementById('colTimeSession');
      this.entryRecordId = document.getElementById('entryRecordId');
      this.entryDate = document.getElementById('entryDate');
      this.entryStatus = document.getElementById('entryStatus');
      this.entryDuration = document.getElementById('entryDuration');
      this.punchTimesBlock = document.getElementById('punchTimesBlock');
      this.entryInTime = document.getElementById('entryInTime');
      this.entryOutTime = document.getElementById('entryOutTime');
      this.previewGrace = document.getElementById('previewGrace');
      this.previewSessionHint = document.getElementById('previewSessionHint');
      this.btnDeleteRecord = document.getElementById('btnDeleteRecord');

      this.modalBulkHolidays = document.getElementById('modalBulkHolidays');
      this.btnCloseBulkHolidays = document.getElementById('btnCloseBulkHolidays');
      this.bulkHolidaysText = document.getElementById('bulkHolidaysText');
      this.btnSaveBulkHolidays = document.getElementById('btnSaveBulkHolidays');

      // SPARK Import Elements
      this.btnSparkImageUpload = document.getElementById('btnSparkImageUpload');
      this.inputSparkFile = document.getElementById('inputSparkFile');
      this.modalSparkImport = document.getElementById('modalSparkImport');
      this.btnCloseSparkImport = document.getElementById('btnCloseSparkImport');
      this.sparkCycleBanner = document.getElementById('sparkCycleBanner');
      this.sparkCycleRangeLabel = document.getElementById('sparkCycleRangeLabel');
      this.sparkCycleMonthPills = document.getElementById('sparkCycleMonthPills');
      this.sparkDropZone = document.getElementById('sparkDropZone');
      this.btnBrowseSparkFile = document.getElementById('btnBrowseSparkFile');
      this.btnPasteSparkImage = document.getElementById('btnPasteSparkImage');
      this.btnTogglePasteArea = document.getElementById('btnTogglePasteArea');
      this.sparkPasteBox = document.getElementById('sparkPasteBox');
      this.sparkPasteText = document.getElementById('sparkPasteText');
      this.btnParsePastedText = document.getElementById('btnParsePastedText');
      this.sparkImportStatus = document.getElementById('sparkImportStatus');
      this.sparkStatusText = document.getElementById('sparkStatusText');
      this.sparkPreviewContainer = document.getElementById('sparkPreviewContainer');
      this.sparkSummaryStats = document.getElementById('sparkSummaryStats');
      this.chkSelectAllSpark = document.getElementById('chkSelectAllSpark');
      this.sparkPreviewBody = document.getElementById('sparkPreviewBody');
      this.btnCancelSparkImport = document.getElementById('btnCancelSparkImport');
      this.btnConfirmSparkImport = document.getElementById('btnConfirmSparkImport');
      this.pendingSparkRows = [];

      this.toastNotification = document.getElementById('toastNotification');
    }

    bindEvents() {
      this.navButtons.forEach((btn) => {
        btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
      });

      this.formOnboarding.addEventListener('submit', (e) => {
        e.preventDefault();
        const enteredName = this.onboardingInputName.value.trim();
        if (!enteredName) return;
        this.data = Storage.initDefault(enteredName);
        this.modalNameOnboarding.classList.remove('open');
        this.renderAll();
        this.showToast(`Welcome, ${enteredName}!`);
      });

      const openPunch = () => {
        const todayStr = TimeEngine.formatDateISO(TimeEngine.getAnchorDate());
        this.openPunchModal(todayStr, null, false);
      };
      this.btnSparkleAction.addEventListener('click', openPunch);
      this.btnLogNewPunch.addEventListener('click', openPunch);

      // Press-and-hold reveal on Home time and days targets
      const holdTargets = Array.from(document.querySelectorAll('.hold-reveal-target'));
      const releaseHolds = () => holdTargets.forEach((el) => el.classList.remove('holding'));
      holdTargets.forEach((el) => {
        el.addEventListener('pointerdown', () => el.classList.add('holding'));
        el.addEventListener('pointerup', () => el.classList.remove('holding'));
        el.addEventListener('pointerleave', () => el.classList.remove('holding'));
        el.addEventListener('pointercancel', () => el.classList.remove('holding'));
        el.addEventListener('contextmenu', (e) => e.preventDefault());
      });
      window.addEventListener('pointerup', releaseHolds);
      window.addEventListener('pointercancel', releaseHolds);
      window.addEventListener('blur', releaseHolds);

      const updatePreview = () => this.updatePunchPreview();
      this.entryDate.addEventListener('change', updatePreview);
      this.entryInTime.addEventListener('input', updatePreview);
      this.entryOutTime.addEventListener('input', updatePreview);

      const handleStatusOrDurationChange = () => {
        const status = this.entryStatus.value;
        const duration = this.entryDuration.value;

        if (status === 'P' || status === 'A') {
          this.colTimeSession.style.display = 'none';
          this.modalTopRow.className = 'form-row-2col-top';
          this.punchTimesBlock.style.display = 'grid';
        } else if (status === 'COFF') {
          this.colTimeSession.style.display = 'none';
          this.modalTopRow.className = 'form-row-2col-top';
          this.punchTimesBlock.style.display = 'none';
        } else {
          this.colTimeSession.style.display = 'flex';
          this.modalTopRow.className = 'form-row-3col';
          this.punchTimesBlock.style.display = (duration === 'FULL') ? 'none' : 'grid';
        }
        updatePreview();
      };

      this.entryStatus.addEventListener('change', handleStatusOrDurationChange);
      this.entryDuration.addEventListener('change', handleStatusOrDurationChange);

      this.formPunch.addEventListener('submit', (e) => {
        e.preventDefault();
        this.savePunchRecord();
      });

      this.btnDeleteRecord.addEventListener('click', () => {
        const targetRec = this.editingRecordId
          ? this.data.records.find((r) => r.id === this.editingRecordId)
          : null;
        const dateToDelete = targetRec ? targetRec.date : this.entryDate.value;
        if (!dateToDelete) return;
        if (confirm(`Delete attendance entry for ${dateToDelete}?`)) {
          if (this.editingRecordId) {
            this.data.records = this.data.records.filter((r) => r.id !== this.editingRecordId && r.date !== dateToDelete);
          } else {
            this.data.records = this.data.records.filter((r) => r.date !== dateToDelete);
          }
          this.data.holidays = this.data.holidays.filter((h) => h.date !== dateToDelete);

          if (!this.data.excludedDates) this.data.excludedDates = [];
          if (!this.data.excludedDates.includes(dateToDelete)) {
            this.data.excludedDates.push(dateToDelete);
          }

          Storage.save(this.data);
          this.closePunchModal();
          this.renderAll();
          this.showToast('Entry deleted');
        }
      });

      this.btnClosePunchModal.addEventListener('click', () => this.closePunchModal());

      if (this.fontSizeButtons) {
        this.fontSizeButtons.forEach((btn) => {
          btn.addEventListener('click', () => {
            this.setFontSize(btn.getAttribute('data-size'));
          });
        });
      }

      this.btnSaveName.addEventListener('click', () => {
        const newName = this.inputSettingsName.value.trim();
        if (newName) {
          this.data.name = newName;
          Storage.save(this.data);
          this.renderAll();
          this.showToast('Name updated');
        }
      });

      this.btnSaveShiftTimes.addEventListener('click', () => {
        const normalize = (val, fallback) => {
          const v = (val || '').trim();
          if (!v) return fallback;
          return v.split(':').length === 2 ? `${v}:00` : v;
        };

        const fnStart = normalize(this.cfgFnStart.value, DEFAULT_SESSIONS.fnStart);
        const fnEnd = normalize(this.cfgFnEnd.value, DEFAULT_SESSIONS.fnEnd);
        const anStart = normalize(this.cfgAnStart.value, DEFAULT_SESSIONS.anStart);
        const anEnd = normalize(this.cfgAnEnd.value, DEFAULT_SESSIONS.anEnd);

        const s1 = TimeEngine.timeStrToSec(fnStart);
        const s2 = TimeEngine.timeStrToSec(fnEnd);
        const s3 = TimeEngine.timeStrToSec(anStart);
        const s4 = TimeEngine.timeStrToSec(anEnd);

        if (s1 === null || s2 === null || s3 === null || s4 === null || s1 >= s2 || s2 > s3 || s3 >= s4) {
          this.showToast('Invalid session timings (FN Start < FN End <= AN Start < AN End)');
          return;
        }

        this.data.sessions = { fnStart, fnEnd, anStart, anEnd };
        Storage.save(this.data);
        this.renderAll();
        this.showToast('Office hours saved');
      });

      this.btnAddHoliday.addEventListener('click', () => {
        const date = this.newHolidayDate.value;
        const name = this.newHolidayName.value.trim();
        if (!date || !name) return;
        this.data.holidays = this.data.holidays.filter((h) => h.date !== date);
        this.data.holidays.push({ date, name });
        this.data.holidays.sort((a, b) => a.date.localeCompare(b.date));
        Storage.save(this.data);
        this.newHolidayDate.value = '';
        this.newHolidayName.value = '';
        this.renderAll();
        this.showToast('Holiday added');
      });

      if (this.btnToggleEditHolidays) {
        this.btnToggleEditHolidays.addEventListener('click', () => {
          this.isEditingHolidays = !this.isEditingHolidays;
          this.updateHolidayEditUI();
        });
      }

      this.btnOpenBulkHolidays.addEventListener('click', () => {
        this.bulkHolidaysText.value = this.data.holidays.map((h) => `${h.date}, ${h.name}`).join('\n');
        this.modalBulkHolidays.classList.add('open');
      });

      this.btnCloseBulkHolidays.addEventListener('click', () => this.modalBulkHolidays.classList.remove('open'));

      this.btnSaveBulkHolidays.addEventListener('click', () => {
        const lines = this.bulkHolidaysText.value.trim().split('\n');
        const list = [];
        lines.forEach((l) => {
          const parts = l.split(',');
          if (parts.length >= 2) {
            const d = parts[0].trim();
            const n = parts.slice(1).join(',').trim();
            if (d && n) list.push({ date: d, name: n });
          }
        });
        list.sort((a, b) => a.date.localeCompare(b.date));
        this.data.holidays = list;
        Storage.save(this.data);
        this.modalBulkHolidays.classList.remove('open');
        this.renderAll();
        this.showToast('Holidays updated');
      });

      // SPARK Import Triggers
      if (this.btnHomeUpload) {
        this.btnHomeUpload.addEventListener('click', () => this.openSparkImportModal());
      }
      if (this.btnSparkImageUpload) {
        this.btnSparkImageUpload.addEventListener('click', () => this.openSparkImportModal());
      }

      if (this.btnBrowseSparkFile) {
        this.btnBrowseSparkFile.addEventListener('click', () => {
          this.clearSparkStatus();
          if (this.inputSparkFile) {
            this.inputSparkFile.value = '';
            this.inputSparkFile.click();
          }
        });
      }

      if (this.btnPasteSparkImage) {
        this.btnPasteSparkImage.addEventListener('click', () => {
          this.clearSparkStatus();
          this.pasteImageFromClipboard();
        });
      }

      window.addEventListener('paste', (e) => {
        const clipboardData = e.clipboardData || window.clipboardData;
        if (!clipboardData) return;

        let imageFile = null;
        if (clipboardData.items) {
          for (let i = 0; i < clipboardData.items.length; i++) {
            const item = clipboardData.items[i];
            if (item.type && item.type.startsWith('image/')) {
              imageFile = item.getAsFile();
              break;
            }
          }
        }

        if (!imageFile && clipboardData.files && clipboardData.files.length > 0) {
          const f = clipboardData.files[0];
          if (f.type && f.type.startsWith('image/')) {
            imageFile = f;
          }
        }

        if (imageFile) {
          e.preventDefault();
          if (!this.modalSparkImport.classList.contains('open')) {
            this.openSparkImportModal();
          }
          this.processSparkFile(imageFile);
        }
      });

      if (this.inputSparkFile) {
        this.inputSparkFile.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          e.target.value = '';
          if (file) this.processSparkFile(file);
        });
      }

      if (this.btnCloseSparkImport) {
        this.btnCloseSparkImport.addEventListener('click', () => this.closeSparkImportModal());
      }
      if (this.btnCancelSparkImport) {
        this.btnCancelSparkImport.addEventListener('click', () => this.closeSparkImportModal());
      }

      if (this.sparkDropZone) {
        ['dragenter', 'dragover'].forEach((eventName) => {
          this.sparkDropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            this.sparkDropZone.classList.add('dragover');
          });
        });
        ['dragleave', 'drop'].forEach((eventName) => {
          this.sparkDropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            this.sparkDropZone.classList.remove('dragover');
          });
        });
        this.sparkDropZone.addEventListener('drop', (e) => {
          const dt = e.dataTransfer;
          const file = dt && dt.files && dt.files[0];
          if (file) this.processSparkFile(file);
        });
      }

      if (this.btnTogglePasteArea) {
        this.btnTogglePasteArea.addEventListener('click', () => {
          this.clearSparkStatus();
          const isHidden = (this.sparkPasteBox.style.display === 'none' || !this.sparkPasteBox.style.display);
          this.sparkPasteBox.style.display = isHidden ? 'flex' : 'none';
          if (isHidden && this.sparkPasteText) this.sparkPasteText.focus();
        });
      }

      if (this.btnParsePastedText) {
        this.btnParsePastedText.addEventListener('click', () => {
          const text = this.sparkPasteText.value.trim();
          if (!text) {
            this.setSparkStatus('Please paste table text first', true);
            return;
          }
          this.processSparkText(text);
        });
      }

      if (this.chkSelectAllSpark) {
        this.chkSelectAllSpark.addEventListener('change', (e) => {
          const checked = e.target.checked;
          const checkboxes = this.sparkPreviewBody.querySelectorAll('input[type="checkbox"]:not(:disabled)');
          checkboxes.forEach((cb) => {
            cb.checked = checked;
            const idx = parseInt(cb.getAttribute('data-idx'), 10);
            if (this.pendingSparkRows[idx]) {
              this.pendingSparkRows[idx].selected = checked;
            }
          });
          this.updateSparkImportButtonCount();
        });
      }

      if (this.btnConfirmSparkImport) {
        this.btnConfirmSparkImport.addEventListener('click', () => this.commitSparkImport());
      }
    }

    openOnboarding() {
      this.modalNameOnboarding.classList.add('open');
      this.onboardingInputName.focus();
    }

    switchTab(tabId) {
      this.navButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
      this.viewPanels.forEach((p) => p.classList.toggle('active', p.id === tabId));
      window.scrollTo({ top: 0, behavior: 'smooth' });

      if (tabId === 'viewHome') this.renderHome();
      if (tabId === 'viewLog') this.renderLog();
    }

    renderAll() {
      if (!this.data) return;
      this.renderHome();
      this.renderLog();
      this.renderSettings();
      this.renderHolidaysList();
    }

    getHolidayName(dateStr) {
      if (!dateStr || !this.data) return null;
      const govHol = this.data.holidays.find((h) => h.date === dateStr);
      if (govHol && govHol.name) return govHol.name;

      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const dayOfWeek = dt.getDay();

      if (dayOfWeek === 0) return 'Sunday';
      if (dayOfWeek === 6 && d >= 8 && d <= 14) return 'Second Saturday';
      return null;
    }

    pruneRecordsToActiveCycle() {
      if (!this.data) return;
      const cycle = TimeEngine.getActiveCycle();
      const beforeLen = (this.data.records || []).length;
      this.data.records = (this.data.records || []).filter((r) => TimeEngine.isDateInCycle(r.date, cycle));
      this.data.excludedDates = (this.data.excludedDates || []).filter((d) => TimeEngine.isDateInCycle(d, cycle));
      if (this.data.records.length !== beforeLen) {
        Storage.save(this.data);
      }
    }

    computeGraceBalance() {
      this.pruneRecordsToActiveCycle();
      const anchor = TimeEngine.getAnchorDate();
      const cycle = TimeEngine.getActiveCycle(anchor);
      const evaluation = TimeEngine.evaluateCycle(
        this.data.records,
        this.data.sessions || DEFAULT_SESSIONS,
        (d) => this.getHolidayName(d)
      );

      // Count remaining working days from today through cycleEnd (15th of cycle end month)
      const holidaysSet = new Set(this.data.holidays.map((h) => h.date));
      const todayISO = TimeEngine.formatDateISO(anchor);
      let cursor = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
      const endDt = cycle.endDt;
      let remainingWorkingDays = 0;

      while (cursor <= endDt) {
        const y = cursor.getFullYear();
        const m = cursor.getMonth();
        const d = cursor.getDate();
        const iso = TimeEngine.formatDateISO(cursor);
        if (iso >= todayISO) {
          const isSun = TimeEngine.isSunday(y, m, d);
          const is2ndSat = TimeEngine.isSecondSaturday(y, m, d);
          const isGovHol = holidaysSet.has(iso);
          if (!isSun && !is2ndSat && !isGovHol) {
            remainingWorkingDays++;
          }
        }
        cursor.setDate(cursor.getDate() + 1);
      }

      return {
        ...evaluation,
        cycle,
        remainingWorkingDays
      };
    }

    renderHome() {
      const p = this.data.name || 'Swaroop';
      const cleanName = p.trim().split(' ')[0];
      this.displayUserName.textContent = `${cleanName},`;

      const { usedSec, remainingSec, isExhausted, cycle, remainingWorkingDays } = this.computeGraceBalance();
      const cycleRangeText = `${TimeEngine.formatDateShort(cycle.cycleStart)} – ${TimeEngine.formatDateShort(cycle.cycleEnd)}`;

      if (isExhausted) {
        if (this.heroCountdownState) this.heroCountdownState.style.display = 'none';
        if (this.heroExhaustedState) this.heroExhaustedState.style.display = 'block';
        if (this.exhaustedCycleInfo) this.exhaustedCycleInfo.textContent = `Grace time period: ${cycleRangeText}`;
        if (this.valExhaustedUsedSummary) {
          this.valExhaustedUsedSummary.textContent = `${TimeEngine.secToHumanMinSec(usedSec)} used of 300m`;
        }
      } else {
        if (this.heroCountdownState) this.heroCountdownState.style.display = 'block';
        if (this.heroExhaustedState) this.heroExhaustedState.style.display = 'none';

        const h = Math.floor(remainingSec / 3600);
        const m = Math.floor((remainingSec % 3600) / 60);
        const s = remainingSec % 60;
        const totalMinutesLeft = Math.ceil(remainingSec / 60);

        this.valHours.textContent = h;
        this.valMinutes.textContent = String(m).padStart(2, '0');
        this.valSeconds.textContent = String(s).padStart(2, '0');
        this.valTotalMinutes.textContent = `~${totalMinutesLeft} Minutes left`;
        this.valUsedSummary.textContent = `${TimeEngine.secToHumanMinSec(usedSec)} used of 300m`;
        this.valDaysRemaining.textContent = remainingWorkingDays;
        if (this.valDaysWord) this.valDaysWord.textContent = remainingWorkingDays === 1 ? 'Day' : 'Days';
        if (this.valGracePerDay) {
          if (remainingWorkingDays > 0) {
            const perDayMins = Math.round(remainingSec / (60 * remainingWorkingDays));
            this.valGracePerDay.textContent = `Has ~${perDayMins} ${perDayMins === 1 ? 'minute' : 'minutes'} / day`;
          } else {
            this.valGracePerDay.textContent = 'No working days left in period';
          }
        }
        this.valTargetDesc.textContent = `Grace time period: ${cycleRangeText}`;
      }
    }

    formatRemarkBadge(evalItem, rec) {
      if (!evalItem) return '';
      if (evalItem.tag === 'holiday') {
        return `<span class="remark-tag remark-tag-leave">${evalItem.holName || 'Holiday'}</span>`;
      }
      if (evalItem.tag === 'od_full') {
        return `<span class="remark-tag remark-tag-od">OD</span>`;
      }
      if (evalItem.tag === 'coff_full') {
        return `<span class="remark-tag remark-tag-coff">COFF</span>`;
      }
      if (evalItem.tag === 'leave_full') {
        return `<span class="remark-tag remark-tag-leave">Leave</span>`;
      }
      if (evalItem.tag === 'absent_full') {
        return `<span class="remark-tag remark-tag-danger">Absent</span>`;
      }

      let badgePart = '';
      if (rec && (rec.status === 'OD_HALF' || (rec.status === 'OD' && (rec.duration === 'FN' || rec.duration === 'AN')))) {
        const half = rec.duration || (evalItem.presentSession === 'AN' ? 'FN' : 'AN');
        badgePart = `<span class="remark-tag remark-tag-od">OD ${half}</span>`;
      } else if (rec && (rec.status === 'CL_HALF' || (rec.status === 'CL' && (rec.duration === 'FN' || rec.duration === 'AN')))) {
        const half = rec.duration || (evalItem.presentSession === 'AN' ? 'FN' : 'AN');
        badgePart = `<span class="remark-tag remark-tag-leave">Leave ${half}</span>`;
      } else if (evalItem.autoDetectedHalf && (evalItem.tag === 'grace_used' || evalItem.tag === 'on_time')) {
        const leaveHalf = evalItem.presentSession === 'FN' ? 'AN' : 'FN';
        badgePart = `<span class="remark-tag remark-tag-leave">Leave ${leaveHalf}</span>`;
      }

      let statusPart = '';
      if (evalItem.tag === 'single_punch') {
        statusPart = `<span class="remark-tag remark-tag-neutral">Single Punch</span>`;
      } else if (evalItem.tag === 'leave_over_60') {
        statusPart = `<span class="remark-tag remark-tag-danger">Leave (&gt;60m)</span>`;
      } else if (evalItem.tag === 'leave_pool_exceeded') {
        statusPart = `<span class="remark-tag remark-tag-danger">Leave (Limit Exceeded)</span>`;
      } else if (evalItem.tag === 'grace_used') {
        statusPart = `<span class="remark-grace-used">-${TimeEngine.secToMMSS(evalItem.deductedSec)}</span>`;
      }

      return [statusPart, badgePart].filter(Boolean).join(' ');
    }

    // ==========================================================================
    // TABULAR LOG (ACTIVE 16TH-15TH CYCLE)
    // ==========================================================================
    renderLog() {
      if (!this.data) return;
      this.pruneRecordsToActiveCycle();

      const anchor = TimeEngine.getAnchorDate();
      const todayISO = TimeEngine.formatDateISO(anchor);
      const cycle = TimeEngine.getActiveCycle(anchor);
      const excluded = new Set(this.data.excludedDates || []);

      if (this.logCycleLabel) {
        this.logCycleLabel.textContent = `${TimeEngine.formatDateShort(cycle.cycleStart)} – ${TimeEngine.formatDateShort(cycle.cycleEnd)}`;
      }

      const evaluation = TimeEngine.evaluateCycle(
        this.data.records,
        this.data.sessions || DEFAULT_SESSIONS,
        (d) => this.getHolidayName(d)
      );

      const recordMap = new Map();
      this.data.records.forEach((r) => recordMap.set(r.date, r));

      let cutoffDate = todayISO < cycle.cycleStart ? cycle.cycleStart : todayISO;
      if (cutoffDate > cycle.cycleEnd) cutoffDate = cycle.cycleEnd;
      this.data.records.forEach((r) => {
        if (TimeEngine.isDateInCycle(r.date, cycle) && r.date > cutoffDate) {
          cutoffDate = r.date;
        }
      });

      const datesSet = new Set();
      this.data.records.forEach((r) => {
        if (TimeEngine.isDateInCycle(r.date, cycle) && !excluded.has(r.date)) {
          datesSet.add(r.date);
        }
      });

      // Include Sundays, Second Saturdays, and Government Holidays in [cycleStart .. cutoffDate]
      const cursor = new Date(cycle.startDt.getFullYear(), cycle.startDt.getMonth(), cycle.startDt.getDate());
      while (cursor <= cycle.endDt) {
        const iso = TimeEngine.formatDateISO(cursor);
        if (iso <= cutoffDate && !excluded.has(iso) && this.getHolidayName(iso)) {
          datesSet.add(iso);
        }
        cursor.setDate(cursor.getDate() + 1);
      }

      const sortedDates = Array.from(datesSet).sort((a, b) => b.localeCompare(a));
      this.logTableBody.innerHTML = '';

      if (sortedDates.length === 0) {
        this.logTableBody.innerHTML = `
          <tr class="table-empty-row">
            <td colspan="5">No attendance records logged in this cycle yet.</td>
          </tr>
        `;
        return;
      }

      sortedDates.forEach((dateStr) => {
        const [y, m, d] = dateStr.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const dayName = dt.toLocaleDateString('en-US', { weekday: 'short' });
        const dateFormatted = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;

        const tr = document.createElement('tr');
        if (dateStr > todayISO) {
          tr.classList.add('row-future');
        }

        const holName = this.getHolidayName(dateStr);
        const rec = recordMap.get(dateStr);
        const isHolidayOnly = (holName || (rec && rec.status === 'PH')) && (!rec || (!rec.inTime && !rec.outTime));

        if (isHolidayOnly) {
          const displayName = holName || 'Public Holiday';
          tr.classList.add('row-holiday');
          tr.style.cursor = 'default';
          tr.innerHTML = `
            <td class="cell-date">${dateFormatted}</td>
            <td class="cell-day">${dayName}</td>
            <td colspan="3" class="cell-holiday-centered">${displayName}</td>
          `;
        } else {
          const isNoPunchStatus = rec && ['OD', 'CL', 'COFF', 'A'].includes(rec.status);
          const inDisplay = (rec && rec.inTime) ? rec.inTime : (isNoPunchStatus ? '--' : '--:--:--');
          const outDisplay = (rec && rec.outTime) ? rec.outTime : (isNoPunchStatus ? '--' : '--:--:--');
          const evalItem = evaluation.resultsMap.get(dateStr);
          const remarksHtml = this.formatRemarkBadge(evalItem, rec);

          if (evalItem && (evalItem.tag === 'leave_over_60' || evalItem.tag === 'leave_pool_exceeded')) {
            tr.classList.add('row-leave-penalty');
          }

          tr.innerHTML = `
            <td class="cell-date">${dateFormatted}</td>
            <td class="cell-day">${dayName}</td>
            <td class="cell-time">${inDisplay}</td>
            <td class="cell-time">${outDisplay}</td>
            <td class="cell-remarks">${remarksHtml}</td>
          `;

          tr.addEventListener('click', () => this.openPunchModal(dateStr, rec ? rec.id : null, true));
        }

        this.logTableBody.appendChild(tr);
      });
    }

    renderSettings() {
      this.inputSettingsName.value = this.data.name || '';
      const s = this.data.sessions || DEFAULT_SESSIONS;
      const padSec = (v, fb) => {
        const t = v || fb;
        return t.split(':').length === 2 ? `${t}:00` : t;
      };
      this.cfgFnStart.value = padSec(s.fnStart, DEFAULT_SESSIONS.fnStart);
      this.cfgFnEnd.value = padSec(s.fnEnd, DEFAULT_SESSIONS.fnEnd);
      this.cfgAnStart.value = padSec(s.anStart, DEFAULT_SESSIONS.anStart);
      this.cfgAnEnd.value = padSec(s.anEnd, DEFAULT_SESSIONS.anEnd);

      this.applyFontSize(this.data && this.data.fontSize ? this.data.fontSize : 'default');
    }

    setFontSize(size) {
      if (!this.data) return;
      this.data.fontSize = size;
      Storage.save(this.data);
      this.applyFontSize(size);
      const labelMap = {
        small: 'Small',
        default: 'Medium',
        large: 'Large',
        xlarge: 'Extra Large'
      };
      this.showToast(`Font size: ${labelMap[size] || size}`);
    }

    applyFontSize(size = 'default') {
      const scaleMap = {
        small: 0.88,
        default: 1.0,
        large: 1.15,
        xlarge: 1.30
      };
      const scale = scaleMap[size] || 1.0;
      document.documentElement.style.setProperty('--ui-font-scale', scale);
      if (this.fontSizeButtons) {
        this.fontSizeButtons.forEach((btn) => {
          btn.classList.toggle('active', btn.getAttribute('data-size') === size);
        });
      }
    }

    updateHolidayEditUI() {
      const editing = Boolean(this.isEditingHolidays);
      if (this.btnOpenBulkHolidays) {
        this.btnOpenBulkHolidays.style.display = editing ? 'inline-block' : 'none';
      }
      if (this.addHolidayRow) {
        this.addHolidayRow.style.display = editing ? 'flex' : 'none';
      }
      if (this.btnToggleEditHolidays) {
        if (editing) {
          this.btnToggleEditHolidays.innerHTML = 'Done';
          this.btnToggleEditHolidays.title = 'Done Editing Holidays';
          this.btnToggleEditHolidays.setAttribute('aria-label', 'Done Editing Holidays');
        } else {
          this.btnToggleEditHolidays.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
            </svg>
          `;
          this.btnToggleEditHolidays.title = 'Edit Holidays';
          this.btnToggleEditHolidays.setAttribute('aria-label', 'Edit Holidays');
        }
      }
      this.renderHolidaysList();
    }

    renderHolidaysList() {
      this.holidaysListContainer.innerHTML = '';
      this.data.holidays.forEach((hol) => {
        const row = document.createElement('div');
        row.className = 'hol-row';
        if (this.isEditingHolidays) {
          row.innerHTML = `
            <div><span class="hol-date">${hol.date}</span><span>${hol.name}</span></div>
            <button type="button" class="btn-del-holiday" style="background: none; border: none; color: #64748b; cursor: pointer;" aria-label="Delete holiday ${hol.name}">✕</button>
          `;
          row.querySelector('button').addEventListener('click', () => {
            this.data.holidays = this.data.holidays.filter((h) => h.date !== hol.date);
            Storage.save(this.data);
            this.renderAll();
          });
        } else {
          row.innerHTML = `<div><span class="hol-date">${hol.date}</span><span>${hol.name}</span></div>`;
        }
        this.holidaysListContainer.appendChild(row);
      });
    }

    openPunchModal(dateStr, recordId = null, fromTableRow = false) {
      this.editingRecordId = recordId;

      const anchor = TimeEngine.getAnchorDate();
      const cycle = TimeEngine.getActiveCycle(anchor);

      this.entryDate.min = cycle.allowedStart;
      this.entryDate.max = cycle.allowedEnd;

      if (!dateStr || !TimeEngine.isDateAllowed(dateStr, cycle)) {
        const todayISO = TimeEngine.formatDateISO(anchor);
        dateStr = TimeEngine.isDateAllowed(todayISO, cycle) ? todayISO : cycle.allowedStart;
      }
      this.entryDate.value = dateStr;

      const rec = (recordId || fromTableRow)
        ? (recordId
          ? this.data.records.find((r) => r.id === recordId)
          : this.data.records.find((r) => r.date === dateStr))
        : null;

      const sessions = this.data.sessions || DEFAULT_SESSIONS;

      if (rec) {
        this.editingRecordId = rec.id;
        this.modalPunchTitle.textContent = 'Edit Attendance';
        this.entryDate.value = rec.date;

        if (rec.status === 'OD_HALF') {
          this.entryStatus.value = 'OD';
          this.entryDuration.value = (rec.duration === 'FN' || rec.duration === 'AN') ? rec.duration : 'FN';
        } else if (rec.status === 'CL_HALF') {
          this.entryStatus.value = 'CL';
          this.entryDuration.value = (rec.duration === 'FN' || rec.duration === 'AN') ? rec.duration : 'FN';
        } else if (rec.status === 'OD') {
          this.entryStatus.value = 'OD';
          this.entryDuration.value = (rec.duration === 'FN' || rec.duration === 'AN') ? rec.duration : 'FULL';
        } else if (rec.status === 'CL') {
          this.entryStatus.value = 'CL';
          this.entryDuration.value = (rec.duration === 'FN' || rec.duration === 'AN') ? rec.duration : 'FULL';
        } else if (rec.status === 'COFF') {
          this.entryStatus.value = 'COFF';
          this.entryDuration.value = 'FULL';
        } else if (rec.status === 'A') {
          this.entryStatus.value = 'A';
          this.entryDuration.value = 'FULL';
        } else {
          this.entryStatus.value = 'P';
          this.entryDuration.value = 'FULL';
        }

        this.entryInTime.value = rec.inTime || '';
        this.entryOutTime.value = rec.outTime || '';
        this.btnDeleteRecord.style.display = 'block';
      } else if (fromTableRow) {
        this.editingRecordId = null;
        this.modalPunchTitle.textContent = 'Edit Attendance';
        this.entryStatus.value = 'P';
        this.entryDuration.value = 'FULL';
        this.entryInTime.value = sessions.fnStart || DEFAULT_SESSIONS.fnStart;
        this.entryOutTime.value = sessions.anEnd || DEFAULT_SESSIONS.anEnd;
        this.btnDeleteRecord.style.display = 'block';
      } else {
        this.editingRecordId = null;
        this.modalPunchTitle.textContent = 'Log Attendance';
        this.entryStatus.value = 'P';
        this.entryDuration.value = 'FULL';
        this.entryInTime.value = sessions.fnStart || DEFAULT_SESSIONS.fnStart;
        this.entryOutTime.value = sessions.anEnd || DEFAULT_SESSIONS.anEnd;
        this.btnDeleteRecord.style.display = 'none';
      }

      if (this.entryStatus.value === 'P' || this.entryStatus.value === 'A') {
        this.colTimeSession.style.display = 'none';
        this.modalTopRow.className = 'form-row-2col-top';
        this.punchTimesBlock.style.display = 'grid';
      } else if (this.entryStatus.value === 'COFF') {
        this.colTimeSession.style.display = 'none';
        this.modalTopRow.className = 'form-row-2col-top';
        this.punchTimesBlock.style.display = 'none';
      } else {
        this.colTimeSession.style.display = 'flex';
        this.modalTopRow.className = 'form-row-3col';
        this.punchTimesBlock.style.display = (this.entryDuration.value === 'FULL') ? 'none' : 'grid';
      }

      this.updatePunchPreview();
      this.modalPunch.classList.add('open');
    }

    closePunchModal() {
      this.modalPunch.classList.remove('open');
      this.editingRecordId = null;
    }

    updatePunchPreview() {
      const status = this.entryStatus.value;
      const duration = this.entryDuration.value;
      let effectiveStatus = status;
      if (status === 'OD' && (duration === 'FN' || duration === 'AN')) effectiveStatus = 'OD_HALF';
      if (status === 'CL' && (duration === 'FN' || duration === 'AN')) effectiveStatus = 'CL_HALF';

      const dateVal = this.entryDate.value;
      const holName = this.getHolidayName(dateVal);
      if (holName) {
        this.previewGrace.textContent = `Holiday (${holName})`;
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = '00:00 grace deducted';
        return;
      }

      const inTime = this.entryInTime.value;
      const outTime = this.entryOutTime.value;
      const isFull = ['OD', 'CL', 'COFF'].includes(effectiveStatus);
      const sessions = this.data.sessions || DEFAULT_SESSIONS;

      if (!isFull && inTime && outTime) {
        const inSec = TimeEngine.timeStrToSec(inTime);
        const outSec = TimeEngine.timeStrToSec(outTime);
        if (inSec !== null && outSec !== null && inSec >= outSec) {
          this.previewGrace.textContent = 'Invalid (In ≥ Out)';
          this.previewGrace.className = 'extra-danger-red';
          this.previewSessionHint.textContent = '';
          return;
        }
      }

      const mockRecord = {
        id: this.editingRecordId || `rec-${(dateVal || '').replace(/-/g, '')}`,
        date: dateVal || TimeEngine.formatDateISO(TimeEngine.getAnchorDate()),
        status: effectiveStatus,
        duration,
        inTime: isFull ? '' : inTime,
        outTime: isFull ? '' : outTime
      };

      // Simulate full chronological cycle evaluation including this record
      const simulatedRecords = (this.data.records || []).filter((r) => r.date !== mockRecord.date && r.id !== this.editingRecordId);
      simulatedRecords.push(mockRecord);
      const evalCycle = TimeEngine.evaluateCycle(simulatedRecords, sessions, (d) => this.getHolidayName(d));
      const res = evalCycle.resultsMap.get(mockRecord.date);

      if (!res) {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = '';
        return;
      }

      if (res.tag === 'od_full') {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = 'Full Day OD (0 grace deducted)';
      } else if (res.tag === 'coff_full') {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = 'Compensatory Off availed (0 grace deducted)';
      } else if (res.tag === 'leave_full') {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = 'Full Day Leave (0 grace deducted)';
      } else if (res.tag === 'absent_full') {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = 'Absent (0 grace deducted)';
      } else if (res.tag === 'single_punch') {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-neutral';
        this.previewSessionHint.textContent = 'Single Punch (excluded from grace deduction)';
      } else if (res.tag === 'leave_over_60') {
        this.previewGrace.textContent = 'Leave (>60m)';
        this.previewGrace.className = 'extra-danger-red';
        this.previewSessionHint.textContent = `Exceeds 60m daily cap or punch bounds (0 deducted)`;
      } else if (res.tag === 'leave_pool_exceeded') {
        this.previewGrace.textContent = 'Leave (Limit Exceeded)';
        this.previewGrace.className = 'extra-danger-red';
        this.previewSessionHint.textContent = `Exceeds 300m cycle allowance (0 deducted)`;
      } else if (res.tag === 'grace_used') {
        this.previewGrace.textContent = `-${TimeEngine.secToMMSS(res.deductedSec)} (${TimeEngine.secToHumanMinSec(res.deductedSec)})`;
        this.previewGrace.className = 'extra-grace-orange';
        const sessionLabel = res.presentSession === 'FN'
          ? `FN (${sessions.fnStart}–${sessions.fnEnd})`
          : (res.presentSession === 'AN' ? `AN (${sessions.anStart}–${sessions.anEnd})` : `Full (${sessions.fnStart}–${sessions.anEnd})`);
        this.previewSessionHint.textContent = `${sessionLabel} · Late ${TimeEngine.secToMMSS(res.lateSec)} + Early ${TimeEngine.secToMMSS(res.earlySec)}`;
      } else {
        this.previewGrace.textContent = '00:00';
        this.previewGrace.className = 'extra-positive-green';
        const sessionLabel = res.presentSession === 'FN'
          ? `FN (${sessions.fnStart}–${sessions.fnEnd})`
          : (res.presentSession === 'AN' ? `AN (${sessions.anStart}–${sessions.anEnd})` : `Full (${sessions.fnStart}–${sessions.anEnd})`);
        this.previewSessionHint.textContent = `${sessionLabel} · On time`;
      }
    }

    savePunchRecord() {
      const date = this.entryDate.value;
      const status = this.entryStatus.value;
      const duration = this.entryDuration.value;
      const inTime = this.entryInTime.value;
      const outTime = this.entryOutTime.value;

      if (!date) {
        this.showToast('Please select a date');
        return;
      }

      const anchor = TimeEngine.getAnchorDate();
      const cycle = TimeEngine.getActiveCycle(anchor);

      if (!TimeEngine.isDateAllowed(date, cycle)) {
        const msg = cycle.isTwoMonthPhase
          ? `Date must be within active cycle (${TimeEngine.formatDateShort(cycle.allowedStart)} – ${TimeEngine.formatDateShort(cycle.allowedEnd)})`
          : 'Please upload or enter attendance for current month (16th onwards)';
        this.showToast(msg);
        return;
      }

      const holName = this.getHolidayName(date);
      if (holName) {
        this.showToast(`Cannot log attendance on a holiday (${holName})`);
        return;
      }

      if (this.editingRecordId) {
        const duplicate = this.data.records.find((r) => r.date === date && r.id !== this.editingRecordId);
        if (duplicate) {
          this.showToast(`An attendance record already exists for ${date}`);
          return;
        }
      } else {
        const existing = this.data.records.find((r) => r.date === date);
        if (existing) {
          this.showToast(`An attendance record already exists for ${date}`);
          return;
        }
      }

      let effectiveStatus = status;
      if (status === 'OD') {
        effectiveStatus = (duration === 'FN' || duration === 'AN') ? 'OD_HALF' : 'OD';
      } else if (status === 'CL') {
        effectiveStatus = (duration === 'FN' || duration === 'AN') ? 'CL_HALF' : 'CL';
      } else if (status === 'COFF') {
        effectiveStatus = 'COFF';
      } else if (status === 'A') {
        effectiveStatus = 'A';
      } else {
        effectiveStatus = 'P';
      }

      const isFullODorLeave = ['OD', 'CL', 'COFF'].includes(effectiveStatus);
      const padSec = (v) => (v && v.split(':').length === 2 ? `${v}:00` : v);
      const normIn = isFullODorLeave ? '' : padSec(inTime);
      const normOut = isFullODorLeave ? '' : padSec(outTime);

      if (!isFullODorLeave && effectiveStatus !== 'A') {
        if (!normIn && !normOut) {
          this.showToast('Please enter at least Punch In or Punch Out time');
          return;
        }
        if (normIn && normOut) {
          const inSec = TimeEngine.timeStrToSec(normIn);
          const outSec = TimeEngine.timeStrToSec(normOut);
          if (inSec === null || outSec === null || inSec >= outSec) {
            this.showToast('Punch In time must be earlier than Punch Out time');
            return;
          }
        }
      }

      const rec = this.editingRecordId ? this.data.records.find((r) => r.id === this.editingRecordId) : null;
      if (rec) {
        rec.id = `rec-${date.replace(/-/g, '')}`;
        rec.date = date;
        rec.status = effectiveStatus;
        rec.duration = duration;
        rec.inTime = normIn;
        rec.outTime = normOut;
      } else {
        this.data.records.push({
          id: `rec-${date.replace(/-/g, '')}`,
          date,
          status: effectiveStatus,
          duration,
          inTime: normIn,
          outTime: normOut
        });
      }

      if (this.data.excludedDates) {
        this.data.excludedDates = this.data.excludedDates.filter((d) => d !== date);
      }

      Storage.save(this.data);
      this.closePunchModal();
      this.renderAll();
      this.showToast('Attendance saved');
    }

    // ==========================================================================
    // SPARK IMPORT & PREVIEW CONTROLLER
    // ==========================================================================
    clearSparkStatus() {
      if (this.sparkImportStatus) {
        this.sparkImportStatus.style.display = 'none';
        this.sparkImportStatus.classList.remove('spark-status-error');
      }
      this.hideToast();
    }

    setSparkStatus(message, isError = false) {
      const modalOpen = Boolean(this.modalSparkImport && this.modalSparkImport.classList.contains('open'));
      if (modalOpen && this.sparkImportStatus && this.sparkStatusText) {
        this.sparkStatusText.textContent = message;
        this.sparkImportStatus.classList.toggle('spark-status-error', isError);
        this.sparkImportStatus.style.display = 'flex';
        this.hideToast();
        return;
      }
      if (isError) {
        this.showToast(message);
      }
    }

    renderSparkCycleBanner() {
      if (!this.sparkCycleBanner) return;
      const cycle = TimeEngine.getActiveCycle();
      if (!cycle.isTwoMonthPhase) {
        if (this.sparkCycleRangeLabel) this.sparkCycleRangeLabel.style.display = 'none';
        this.sparkCycleBanner.style.display = 'none';
        return;
      }

      const startShort = TimeEngine.formatDateShort(cycle.cycleStart);
      const endShort = TimeEngine.formatDateShort(cycle.cycleEnd);
      const [prevMInfo, curMInfo] = cycle.allowedMonths;
      const monthLabel = (ym) => new Date(ym.year, ym.month - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      const countForMonth = (ym) => (this.data.records || []).filter((r) => {
        const [y, m] = r.date.split('-').map(Number);
        return y === ym.year && m === ym.month;
      }).length;
      const chipHtml = (ym, count) => {
        const cls = count > 0 ? 'imported' : 'missing';
        const dayWord = count === 1 ? 'day' : 'days';
        return `<div class="cycle-month-pill ${cls}"><span class="cycle-month-name">${monthLabel(ym)}</span><span class="cycle-month-status"><span class="cycle-month-fetched">Fetched</span> <span class="cycle-month-count">${count} ${dayWord}</span></span></div>`;
      };

      const prevCount = countForMonth(prevMInfo);
      const curCount = countForMonth(curMInfo);

      if (this.sparkCycleRangeLabel) {
        this.sparkCycleRangeLabel.textContent = `${startShort} – ${endShort}`;
        this.sparkCycleRangeLabel.style.display = 'inline';
      }

      this.sparkCycleMonthPills.innerHTML = chipHtml(prevMInfo, prevCount) + chipHtml(curMInfo, curCount);
      this.sparkCycleBanner.style.display = 'block';
    }

    openSparkImportModal() {
      if (!this.modalSparkImport) return;
      this.pendingSparkRows = [];
      this.clearSparkStatus();
      this.sparkPreviewContainer.style.display = 'none';
      if (this.sparkPasteBox) this.sparkPasteBox.style.display = 'none';
      if (this.sparkPasteText) this.sparkPasteText.value = '';
      this.renderSparkCycleBanner();
      this.modalSparkImport.classList.add('open');
    }

    closeSparkImportModal() {
      if (!this.modalSparkImport) return;
      this.modalSparkImport.classList.remove('open');
      this.clearSparkStatus();
      this.pendingSparkRows = [];
    }

    getOutOfRangeErrorMessage(rows, isImage) {
      const cycle = TimeEngine.getActiveCycle();
      if (rows && (rows.otherMonthCount > 0 || rows.otherMonthHeader)) {
        if (cycle.isTwoMonthPhase) {
          const startShort = TimeEngine.formatDateShort(cycle.cycleStart);
          const endShort = TimeEngine.formatDateShort(cycle.cycleEnd);
          return `Please upload previous or current month attendance report covering ${startShort} – ${endShort}`;
        }
        return 'Please upload attendance report of current month';
      }
      if (isImage) {
        return 'Screenshot resolution too low for OCR. Please click "Generate Attendance Report" on SPARK to download the PDF.';
      }
      return 'No valid attendance rows found in file';
    }

    async processSparkFile(file) {
      if (!file) return;

      const fileName = file.name || 'clipboard-image.png';
      this.setSparkStatus(`Reading ${fileName}...`, false);
      this.sparkPreviewContainer.style.display = 'none';

      try {
        const cycle = TimeEngine.getActiveCycle();
        const isPdf = (file.type === 'application/pdf') || /\.pdf$/i.test(fileName);
        const isImage = (file.type && file.type.startsWith('image/')) || /\.(png|jpe?g|webp|bmp)$/i.test(fileName);
        const isExcel = /\.(xlsx|xls)$/i.test(fileName);
        const isCsvOrText = /\.(csv|txt|tsv)$/i.test(fileName) || (file.type && file.type.includes('text'));

        let rows = [];

        if (isPdf) {
          this.sparkStatusText.textContent = 'Parsing SPARK PDF report...';
          const buffer = await file.arrayBuffer();
          rows = await SparkParser.parsePdf(buffer, cycle);
        } else if (isImage) {
          this.sparkStatusText.textContent = 'Running OCR on SPARK table screenshot...';
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          rows = await SparkParser.parseImage(dataUrl, (pct) => {
            this.sparkStatusText.textContent = `Recognizing SPARK table... ${pct}%`;
          }, cycle);
        } else if (isExcel) {
          this.sparkStatusText.textContent = 'Parsing Excel sheet...';
          const binary = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsBinaryString(file);
          });
          rows = SparkParser.parseSheet(binary, cycle);
        } else if (isCsvOrText) {
          this.sparkStatusText.textContent = 'Parsing CSV/Text...';
          const text = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsText(file);
          });
          rows = SparkParser.parseText(text, cycle);
        } else {
          const binary = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsBinaryString(file);
          });
          rows = SparkParser.parseSheet(binary, cycle);
        }

        this.sparkImportStatus.style.display = 'none';

        if (!rows || rows.length === 0) {
          const msg = this.getOutOfRangeErrorMessage(rows, isImage);
          this.setSparkStatus(msg, true);
          return;
        }

        this.populateSparkPreview(rows);
      } catch (err) {
        console.error('SPARK extraction error:', err);
        this.setSparkStatus(`Extraction failed: ${err.message || 'Could not parse file'}`, true);
      }
    }

    async pasteImageFromClipboard() {
      if (navigator.clipboard && navigator.clipboard.read) {
        try {
          this.setSparkStatus('Reading image from clipboard...', false);
          this.sparkPreviewContainer.style.display = 'none';

          const items = await navigator.clipboard.read();
          let imageBlob = null;
          for (const item of items) {
            for (const type of item.types) {
              if (type.startsWith('image/')) {
                imageBlob = await item.getType(type);
                break;
              }
            }
            if (imageBlob) break;
          }

          if (imageBlob) {
            const file = new File([imageBlob], 'clipboard-screenshot.png', { type: imageBlob.type || 'image/png' });
            await this.processSparkFile(file);
          } else {
            this.setSparkStatus('No image in clipboard. Press Ctrl+V to paste directly.', true);
          }
        } catch (err) {
          console.warn('Clipboard read error:', err);
          this.setSparkStatus('Clipboard access restricted. Press Ctrl+V to paste image directly.', true);
        }
      } else {
        this.setSparkStatus('Please press Ctrl+V to paste your copied image.', true);
      }
    }

    processSparkText(rawText) {
      this.setSparkStatus('Parsing SPARK table rows...', false);
      this.sparkPreviewContainer.style.display = 'none';

      try {
        const cycle = TimeEngine.getActiveCycle();
        const rows = SparkParser.parseText(rawText, cycle);
        this.sparkImportStatus.style.display = 'none';

        if (!rows || rows.length === 0) {
          const msg = this.getOutOfRangeErrorMessage(rows, false);
          this.setSparkStatus(msg, true);
          return;
        }

        this.populateSparkPreview(rows);
      } catch (err) {
        console.error(err);
        this.setSparkStatus('Could not parse text', true);
      }
    }

    populateSparkPreview(rawRows) {
      if (!rawRows || rawRows.length === 0) {
        this.showToast('No valid attendance rows found');
        return;
      }

      const cycle = TimeEngine.getActiveCycle();
      const holidaysSet = new Set(this.data.holidays.map((h) => h.date));
      const preparedRows = [];
      let workingCount = 0;
      let holidayExcludedCount = 0;

      rawRows.forEach((r) => {
        if (!r.date || !TimeEngine.isDateAllowed(r.date, cycle)) return;

        const [y, m, d] = r.date.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const dayOfWeek = dt.getDay();
        const isSunday = dayOfWeek === 0;
        const is2ndSat = (dayOfWeek === 6 && d >= 8 && d <= 14);
        const isGovHol = holidaysSet.has(r.date);
        const isMarkedPH = (r.status === 'PH');
        const isHoliday = (isSunday || is2ndSat || isGovHol || isMarkedPH);

        let holidayLabel = '';
        if (isGovHol) holidayLabel = this.getHolidayName(r.date) || 'Government Holiday';
        else if (isSunday) holidayLabel = 'Sunday';
        else if (is2ndSat) holidayLabel = 'Second Saturday';
        else if (isMarkedPH) holidayLabel = 'Public Holiday';

        const item = {
          date: r.date,
          dayName: dt.toLocaleDateString('en-US', { weekday: 'short' }),
          dateDisplay: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
          inTime: r.inTime || '',
          outTime: r.outTime || '',
          status: r.status || 'P',
          duration: r.duration || 'FULL',
          isHoliday,
          holidayLabel,
          selected: !isHoliday
        };

        if (isHoliday) holidayExcludedCount++;
        else workingCount++;

        preparedRows.push(item);
      });

      const rowMap = new Map();
      preparedRows.forEach((row) => {
        if (!rowMap.has(row.date)) {
          rowMap.set(row.date, row);
        } else {
          const existing = rowMap.get(row.date);
          if ((!existing.inTime || !existing.outTime) && (row.inTime && row.outTime)) {
            rowMap.set(row.date, row);
          }
        }
      });

      const finalRows = Array.from(rowMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      this.pendingSparkRows = finalRows;

      if (finalRows.length === 0) {
        const msg = this.getOutOfRangeErrorMessage({ otherMonthCount: 1 }, false);
        this.setSparkStatus(msg, true);
        return;
      }

      // Compute chronological preview remarks merged with existing cycle records
      const mergedForPreview = new Map();
      (this.data.records || []).forEach((r) => mergedForPreview.set(r.date, r));
      finalRows.forEach((row) => {
        if (!row.isHoliday) {
          mergedForPreview.set(row.date, {
            id: `rec-${row.date.replace(/-/g, '')}`,
            date: row.date,
            status: row.status,
            duration: row.duration,
            inTime: row.inTime,
            outTime: row.outTime
          });
        }
      });

      const previewEval = TimeEngine.evaluateCycle(
        Array.from(mergedForPreview.values()),
        this.data.sessions || DEFAULT_SESSIONS,
        (d) => this.getHolidayName(d)
      );

      this.sparkPreviewBody.innerHTML = '';

      finalRows.forEach((row, idx) => {
        const tr = document.createElement('tr');
        if (row.isHoliday) {
          tr.className = 'row-holiday-excluded';
          tr.innerHTML = `
            <td><input type="checkbox" disabled></td>
            <td><strong>${row.dateDisplay}</strong> <span style="color:#64748b; font-size:10px;">${row.dayName}</span></td>
            <td><span class="badge-excluded-tag">Holiday (${row.holidayLabel})</span></td>
            <td style="color:#64748b;">${row.inTime || '--'}</td>
            <td style="color:#64748b;">${row.outTime || '--'}</td>
            <td><span class="badge-excluded-tag">Punches Excluded</span></td>
          `;
        } else {
          const isNoPunchStatus = ['OD', 'CL', 'COFF', 'A'].includes(row.status);
          const inDisp = row.inTime ? row.inTime : (isNoPunchStatus ? '--' : '--:--:--');
          const outDisp = row.outTime ? row.outTime : (isNoPunchStatus ? '--' : '--:--:--');

          let statusBadge = 'Present';
          if (row.status === 'OD') statusBadge = `<span class="remark-tag remark-tag-od">OD</span>`;
          else if (row.status === 'OD_HALF') statusBadge = `<span class="remark-tag remark-tag-od">OD ${row.duration}</span>`;
          else if (row.status === 'COFF') statusBadge = `<span class="remark-tag remark-tag-coff">COFF</span>`;
          else if (row.status === 'CL') statusBadge = `<span class="remark-tag remark-tag-leave">Leave</span>`;
          else if (row.status === 'CL_HALF') statusBadge = `<span class="remark-tag remark-tag-leave">Leave ${row.duration}</span>`;
          else if (row.status === 'A') statusBadge = `<span class="remark-tag remark-tag-danger">Absent</span>`;

          const evalItem = previewEval.resultsMap.get(row.date);
          const remarksHtml = this.formatRemarkBadge(evalItem, row);

          tr.innerHTML = `
            <td><input type="checkbox" data-idx="${idx}" ${row.selected ? 'checked' : ''}></td>
            <td><strong>${row.dateDisplay}</strong> <span style="color:#64748b; font-size:10px;">${row.dayName}</span></td>
            <td>${statusBadge}</td>
            <td class="cell-time">${inDisp}</td>
            <td class="cell-time">${outDisp}</td>
            <td>${remarksHtml}</td>
          `;

          const cb = tr.querySelector('input[type="checkbox"]');
          cb.addEventListener('change', (e) => {
            row.selected = e.target.checked;
            this.updateSparkImportButtonCount();
          });
        }

        this.sparkPreviewBody.appendChild(tr);
      });

      this.sparkSummaryStats.textContent = `${workingCount} working days found · ${holidayExcludedCount} holidays excluded`;
      if (this.chkSelectAllSpark) this.chkSelectAllSpark.checked = true;
      this.updateSparkImportButtonCount();
      this.sparkPreviewContainer.style.display = 'block';
    }

    updateSparkImportButtonCount() {
      const selectedCount = this.pendingSparkRows.filter((r) => r.selected && !r.isHoliday).length;
      this.btnConfirmSparkImport.textContent = `Confirm & Import (${selectedCount})`;
      this.btnConfirmSparkImport.disabled = (selectedCount === 0);
    }

    commitSparkImport() {
      const selectedRows = this.pendingSparkRows.filter((r) => r.selected && !r.isHoliday);
      if (selectedRows.length === 0) {
        this.showToast('No records selected to import');
        return;
      }

      const cycle = TimeEngine.getActiveCycle();
      const recordMap = new Map();
      this.data.records.forEach((r) => {
        if (TimeEngine.isDateInCycle(r.date, cycle)) {
          recordMap.set(r.date, r);
        }
      });

      let importedCount = 0;
      selectedRows.forEach((r) => {
        if (!TimeEngine.isDateAllowed(r.date, cycle)) return;

        if (r.inTime && r.outTime) {
          const inSec = TimeEngine.timeStrToSec(r.inTime);
          const outSec = TimeEngine.timeStrToSec(r.outTime);
          if (inSec !== null && outSec !== null && inSec >= outSec) {
            return;
          }
        }

        const recId = `rec-${r.date.replace(/-/g, '')}`;
        recordMap.set(r.date, {
          id: recId,
          date: r.date,
          status: r.status,
          duration: r.duration || 'FULL',
          inTime: r.inTime,
          outTime: r.outTime
        });
        if (this.data.excludedDates) {
          this.data.excludedDates = this.data.excludedDates.filter((d) => d !== r.date);
        }
        importedCount++;
      });

      this.data.records = Array.from(recordMap.values()).sort((a, b) => b.date.localeCompare(a.date));
      Storage.save(this.data);

      this.closeSparkImportModal();
      this.renderAll();
      this.showToast(`Imported ${importedCount} records from SPARK`);
    }

    showToast(msg) {
      if (!this.toastNotification) return;
      this.toastNotification.textContent = msg;
      this.toastNotification.classList.add('show');
      clearTimeout(this._t);
      this._t = setTimeout(() => this.toastNotification.classList.remove('show'), 3200);
    }

    hideToast() {
      if (!this.toastNotification) return;
      clearTimeout(this._t);
      this.toastNotification.classList.remove('show');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.TimeEngine = TimeEngine;
    window.SparkParser = SparkParser;
    window.app = new AppController();
  });
})();
