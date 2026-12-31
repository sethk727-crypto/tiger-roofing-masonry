#!/usr/bin/env python3
"""Makes one letter per house, plus address labels (30 a sheet, Avery 5160 size), from a private list.

From the storm map: Find homes, then the CSV button in Leads, then
  python3 storm_letters.py stormstrike-leads.csv ambler out-folder
From any other list with the columns street, town and zip, say what was reported and if it was hail or wind:
  python3 storm_letters.py list.csv wayne out-folder "On May 20, ..." hail

Say only what the weather service really reported. This repo is public, so never save a list or finished letters here."""
import csv, datetime, html, os, re, sys
from pathlib import Path
import qrcode, qrcode.image.svg
from playwright.sync_api import sync_playwright

listing, area, out = sys.argv[1:4]
storm, kind = (sys.argv[4:6] + [None, None])[:2]
here = Path(__file__).resolve().parent
out = Path(out).resolve()
if here.parent in [out, *out.parents]:
    sys.exit('Pick a folder outside this repo. It is public.')
DAMAGE = {'hail': 'hail that size can knock the grit off shingles, and from the yard you usually can’t see it.',
          'wind': 'wind can lift a shingle and lay it right back down, so from the yard everything looks normal.'}
code = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=2, image_factory=qrcode.image.svg.SvgPathImage)
code.add_data(f'https://www.tigerroofingmasonry.co/check/?utm_source=mailer&utm_campaign=storm-letter-{area}')
svg = re.sub(r'<\?xml.*?\?>', '', code.make_image().to_string(encoding='unicode'))
svg = re.sub(r' (width|height)="[^"]*mm"', '', svg)
top, rest = (here / 'storm-letter.html').read_text().split('<!--START-->')
one, end = rest.split('<!--END-->')
one = one.replace('>QR<', '>' + svg + '<')
homes = list(csv.DictReader(open(listing, encoding='utf-8-sig')))
for h in homes:
    if not h.get('street'):  # the storm map's file: "12 Oak Ln, Ambler, PA, 19002" and a note about the house and the storm
        h['street'], h['town'], _, h['zip'] = [x.strip() for x in h['address'].split(',')]
        note = h['notes']
        h['built'] = re.search(r'built (\d{4})', note)[1]
        size = re.search(r'([\d.]+)″ hail', note)
        day = datetime.datetime.strptime(re.search(r'[A-Z][a-z]{2} \d{1,2}, \d{4}', note)[0], '%b %d, %Y')
        what = f'hail about {size[1]} inch{"" if size[1] == "1" else "es"} wide' if size else 'storm damage'
        h['kind'], h['storm'] = ('hail' if size else 'wind'), f'On {day:%B} {day.day}, {what} was reported close to your street.'
    h['kind'], h['storm'] = h.get('kind') or kind, h.get('storm') or storm
    if h['kind'] not in DAMAGE or not h['storm']:
        sys.exit(f'Say what was reported, and hail or wind, for {h["street"]}.')
def age(h):
    if not h.get('built'): return ''
    return f'<p>Property records say your house was built in {h["built"]}. If it still has its first roof, that roof is about {datetime.date.today().year - int(h["built"])} years old.</p>'
e = lambda s: html.escape(s.strip(), quote=False)
letters = top + ''.join(one.replace('STREET', e(h['street'])).replace('TOWN', e(h['town'])).replace('ZIPCODE', e(h['zip']))
    .replace('STORMLINE', e(h['storm'])).replace('DAMAGELINE', DAMAGE[h['kind']]).replace('AGELINE', age(h)) for h in homes) + end
labels = '''<!DOCTYPE html><meta charset="utf-8"><style>@page{size:8.5in 11in;margin:0}*{box-sizing:border-box;margin:0}
.s{width:8.5in;height:11in;padding:.5in .1875in 0;display:grid;grid-template-columns:repeat(3,2.625in);column-gap:.125in;grid-auto-rows:1in;break-after:page}
.s:last-child{break-after:auto}p{font:11pt/1.35 Arial,sans-serif;padding:.16in .15in 0 .22in;overflow:hidden}</style>'''
for i in range(0, len(homes), 30):
    labels += '<div class="s">' + ''.join(f'<p>To the owner of<br>{e(h["street"])}<br>{e(h["town"])}, PA {e(h["zip"])}</p>' for h in homes[i:i + 30]) + '</div>'
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None)
    page = b.new_page()
    for name, text in ((f'letters-{area}', letters), (f'labels-{area}', labels)):
        f = here / f'.build-{name}.html'
        f.write_text(text)
        try:
            page.goto(f.as_uri())
            if name.startswith('letters'):
                over = page.evaluate("[...document.querySelectorAll('.letter')].filter(x => x.scrollHeight > x.clientHeight + 1).length")
                if over: sys.exit(f'{over} letters do not fit on one page.')
            page.pdf(path=str(out / f'{name}.pdf'), print_background=True, prefer_css_page_size=True)
        finally:
            f.unlink()
    b.close()
print(len(homes), 'letters for', area)
