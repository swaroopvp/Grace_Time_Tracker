# Grace Time Tracker
> **Ultra-Minimalist Office Attendance & Monthly 300-Minute Grace Time Tracker**

A mobile-first web app with a distraction-free, typography-driven welcome screen that tracks your monthly **300-minute (05:00:00)** grace time allowance across the **16th–15th** billing cycle:

- **Remaining Grace Time Countdown** to exact hours, minutes, and seconds (`h m s`, `~XXX Minutes left`, and used summary)
- **Active 16th–15th Billing Cycle** with automatic `localStorage` pruning outside the active cycle
- **Exact Session & Punch Evaluation**:
  - Full-Day (`10:15:00`–`17:15:00`, bounds `<= 11:15:00` & `>= 16:15:00`)
  - Half-Day Forenoon Present / AN Leave (`10:15:00`–`13:15:00`, bounds `<= 11:15:00` & `>= 12:15:00`)
  - Half-Day Afternoon Present / FN Leave (`14:00:00`–`17:15:00`, bounds `<= 15:00:00` & `>= 16:15:00`)
  - Daily `60:00` (`3600s`) cap (`Leave (>60m)`) and `300:00` (`18,000s`) pool exhaustion enforcement (`Leave (Limit Exceeded)`)
  - Automatic exclusion of single-punch days, Sundays, Second Saturdays, Public/Government Holidays, Full-Day Leave, and OD
- **Official SPARK Attendance Importer**: Supports PDF, screenshot OCR (with desktop calendar auto-crop), Excel/CSV, clipboard image paste (`Ctrl+V`), and table text paste, with date-aware single-month (`16th–end`) and two-month (`1st–15th`) merge guidance

Built with **Vanilla HTML5, CSS3, and JavaScript** with **zero build step** and `localStorage` persistence, ready for direct deployment to **GitHub Pages**.

---

## Deployment to GitHub Pages (swaroopvp)

- **Live URL:** `https://swaroopvp.github.io/Grace_Time_Tracker/`
- **Repository:** `https://github.com/swaroopvp/Grace_Time_Tracker.git`

```bash
git push -u origin main
```
