# Storm alerts

`python3 storm_check.py` looks at the National Weather Service forecast for the next 7 days and
at storm damage reports from the last 2 days in Delaware, Montgomery, Chester, Bucks and
Philadelphia counties. When a storm qualifies it writes a finished email to `out/`.

**It never sends anything.** Paste the HTML into an email service (the unsubscribe tag is in
Brevo's format; change it if you use another service) and send only to people who asked to hear
from us.

An email is written when there is:
- before a storm: a wind, severe thunderstorm, tornado, tropical or ice alert, a severe
  thunderstorm risk of "slight" or higher, or a forecast gust of 50+ mph
- after a storm: hail of 1 inch or more, or 5+ wind damage / 58+ mph reports in one day

Change those limits at the top of `storm_check.py`. Replay an old storm with
`--since 2026-11-12 --until 2026-11-12`.
