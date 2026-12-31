#!/usr/bin/env python3
"""Makes the print file for one mailing area: python3 build.py garnet-valley [postcard, letter or storm-cards]
Each area gets its own QR code, so the app's report shows which mailing brought the visit.
Needs: pip install qrcode playwright. Set CHROMIUM to use a browser you already have."""
import os, re, shutil, subprocess, sys
from pathlib import Path
import qrcode, qrcode.image.svg
from playwright.sync_api import sync_playwright

area = sys.argv[1] if len(sys.argv) > 1 else 'general'
if not re.fullmatch(r'[a-z0-9-]{2,40}', area):
    sys.exit('Use small letters, numbers and dashes for the area.')
piece = sys.argv[2] if len(sys.argv) > 2 else 'postcard'
if piece not in ('postcard', 'letter', 'storm-cards'):
    sys.exit('Pick postcard, letter or storm-cards.')
here = Path(__file__).resolve().parent
campaign = f'letter-{area}' if piece == 'letter' else area
link = f'https://www.tigerroofingmasonry.co/check/?utm_source=mailer&utm_campaign={campaign}'
code = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=2, image_factory=qrcode.image.svg.SvgPathImage)
code.add_data(link)
svg = re.sub(r'<\?xml.*?\?>', '', code.make_image().to_string(encoding='unicode'))
svg = re.sub(r' (width|height)="[^"]*mm"', '', svg)
page_file = here / f'.build-{area}.html'
page_file.write_text((here / f'{piece}.html').read_text().replace('>QR<', '>' + svg + '<').replace('AREA', area.replace('-', ' ').title()))
out = here / {'postcard': f'mailer-{area}.pdf', 'letter': f'letter-{area}.pdf', 'storm-cards': 'storm-cards.pdf'}[piece]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None)
        page = b.new_page()
        page.goto(page_file.as_uri())
        page.pdf(path=str(out), print_background=True, prefer_css_page_size=True)
        b.close()
finally:
    page_file.unlink()
if shutil.which('gs'):  # turn letters into shapes, so the print shop needs no fonts
    raw = out.with_suffix('.raw.pdf')
    out.rename(raw)
    subprocess.run(['gs', '-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pdfwrite', '-dNoOutputFonts', '-dPDFSETTINGS=/prepress',
                    '-dDownsampleColorImages=false', f'-sOutputFile={out}', str(raw)], check=True)
    raw.unlink()
else:
    print('Ghostscript is missing, so the fonts are embedded instead of outlined.')
print(out, link)
