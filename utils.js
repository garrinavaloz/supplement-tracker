// ===== SHARED HELPERS =====
// Date math, labels and scheduling rules used by more than one page.
// Each page script extends this with its own page-specific helpers via
// Object.assign(U, { ... }) (a page-level method with the same name wins).
const U = {
  // Escape text before putting it into HTML (names, notes, etc. typed by the user).
  esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  },
  // Only allow http(s) links; anything else (e.g. javascript:) becomes '#'.
  safeUrl(u) {
    const s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? this.esc(s) : '#';
  },
  id() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },
  today() { return this.fmt(new Date()); },
  fmt(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },
  parseDate(s) { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); },
  daysBetween(a, b) { return Math.floor((b - a) / 86400000); },
  timingLabel(t) {
    const m = { water_soluble: 'With Water', fat_soluble: 'With Fatty Meal', pre_workout: 'Pre-Workout', post_workout: 'Post-Workout', before_bed: 'Before Bed' };
    return m[t] || t;
  },
  timingIcon(t) {
    const m = { water_soluble: '💧', fat_soluble: '🥑', pre_workout: '⚡', post_workout: '🏋️', before_bed: '🌙' };
    return m[t] || '💊';
  },
  isScheduled(supp, dateStr) {
    const start = this.parseDate(supp.startDate);
    const date = this.parseDate(dateStr);
    if (date < start) return false;
    if (!supp.active) return false;
    if (supp.cycle && supp.cycle.type === 'cycle') {
      const cycleStart = supp.cycle.startDate ? this.parseDate(supp.cycle.startDate) : start;
      const totalCycle = supp.cycle.onDays + supp.cycle.offDays;
      const dayNum = ((this.daysBetween(cycleStart, date) % totalCycle) + totalCycle) % totalCycle;
      if (dayNum >= supp.cycle.onDays) return false;
    }
    if (supp.frequency === 'once_weekly') {
      return date.getDay() === start.getDay();
    }
    return true;
  },
  addDays(dateStr, n) {
    const d = this.parseDate(dateStr);
    d.setDate(d.getDate() + n);
    return this.fmt(d);
  },

  // Compute history of windows for a flexible-cycle reminder.
  // rLogs: pre-filtered logs for this reminder (from reminder_logs table).
  // Returns array of window objects up to and including the current/next window.
  computeWindowHistory(reminder, rLogs) {
    if (!reminder.flexibleCycle || !reminder.cycleConfig) return [];
    const { intervalValue, intervalUnit, windowDays } = reminder.cycleConfig;
    const intervalDays = intervalUnit === 'weeks' ? intervalValue * 7 : intervalValue;
    const completions = (rLogs || []).filter(l => l.completed);

    let windowStart = reminder.startDate;
    const today = this.today();
    const windows = [];
    let safety = 0;

    while (windowStart <= today && safety < 1000) {
      safety++;
      const windowEnd = this.addDays(windowStart, windowDays - 1);
      // Search the full interval period — a retroactive log anywhere in the period
      // (not just within the window) counts and advances the schedule from that date.
      const periodEnd = this.addDays(windowStart, intervalDays - 1);
      const completion = completions.find(l => l.date >= windowStart && l.date <= periodEnd);

      windows.push({
        windowStart,
        windowEnd,
        completed: !!completion,
        completionDate: completion ? completion.date : null,
        isCurrent: windowStart <= today && windowEnd >= today,
        isPast: windowEnd < today
      });

      windowStart = completion
        ? this.addDays(completion.date, intervalDays)
        : this.addDays(windowStart, intervalDays);
    }

    // Append the next upcoming window if we advanced past today
    if (windowStart > today) {
      const windowEnd = this.addDays(windowStart, windowDays - 1);
      windows.push({
        windowStart, windowEnd,
        completed: false, completionDate: null,
        isCurrent: false, isPast: false
      });
    }

    return windows;
  }
};
