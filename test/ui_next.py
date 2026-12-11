"""v0.9 checks: lots say whether they were mass treated; the Doctor screen moves to the next blank box."""
import asyncio, sys
from playwright.async_api import async_playwright

URL = 'http://localhost:8765/demo.html'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'test'

TOP = '''(sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight]; }'''


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                  geolocation={'latitude': 45.0, 'longitude': -110.0}, permissions=['geolocation'])
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append('console:' + m.text) if m.type == 'error' and 'favicon' not in m.text and '404' not in m.text else None)
        await pg.goto(URL)
        await pg.evaluate('localStorage.clear()')
        await pg.goto(URL)
        await pg.wait_for_timeout(800)
        await pg.click('text=Christian Peterson')
        await pg.wait_for_timeout(500)
        shot = lambda n, full=False: pg.screenshot(path=f'{OUT}/{n}.png', full_page=full)
        blur = lambda: pg.evaluate('document.activeElement && document.activeElement.blur()')

        # --- Lot 1: temp 10 head, mass treat the rest. Lot 2: nobody treated. ---
        await blur(); await pg.wait_for_timeout(100); await pg.click('nav >> text=Chute'); await pg.wait_for_timeout(300)
        await pg.fill('#purchaseDate', '2026-12-02')
        await pg.click('.chip:has-text("Worland")')
        await pg.select_option('.card select >> nth=0', 'East pasture')
        await pg.fill('#startTag', '3616')
        await pg.click('text=Start processing'); await pg.wait_for_timeout(300)
        if await pg.locator('.modal button:has-text("Start anyway")').count():
            await pg.click('.modal button:has-text("Start anyway")'); await pg.wait_for_timeout(300)
        for w, t in [('312', '4.6'), ('320', '5.1'), ('330', '2.8'), ('318', '4.4'), ('325', '4.9'), ('311', '3.2'), ('321', '4.5'), ('319', '4.8'), ('315', '4.2'), ('322', '5.0')]:
            await pg.fill('#chuteWeight', w); await pg.press('#chuteWeight', 'Enter')
            await pg.fill('#chuteTemp', t); await pg.press('#chuteTemp', 'Enter')
            await pg.wait_for_timeout(120)
        await pg.click('text=Mass treat the rest'); await pg.wait_for_timeout(200)
        await pg.click('summary:has-text("Add a run of tags")')
        await pg.fill('details textarea', '3626-3677')
        await pg.click('text=Add these calves'); await pg.wait_for_timeout(200)
        await pg.click('.modal .btn.primary'); await pg.wait_for_timeout(300)
        await pg.click('text=Finish'); await pg.wait_for_timeout(300)

        await pg.fill('#startTag', '3700')
        await pg.click('text=Start processing'); await pg.wait_for_timeout(300)
        if await pg.locator('.modal button:has-text("Start anyway")').count():
            await pg.click('.modal button:has-text("Start anyway")'); await pg.wait_for_timeout(300)
        for w in ['340', '350', '345']:
            if w == '350': await pg.click('#sex-heifer')
            await pg.fill('#chuteWeight', w); await pg.press('#chuteWeight', 'Enter')
            await pg.fill('#chuteTemp', '2.1'); await pg.press('#chuteTemp', 'Enter'); await pg.wait_for_timeout(120)
        await pg.click('text=Finish'); await pg.wait_for_timeout(300)

        rows = await pg.locator('.batch-row').all_text_contents()
        lot1 = next(r for r in rows if '3616' in r)
        lot2 = next(r for r in rows if '3700' in r)
        print('lot 1:', ' '.join(lot1.split()))
        print('lot 2:', ' '.join(lot2.split()))
        assert 'Mass treated: Yes · Draxxin at processing, 52 of 62 + 8 for high temps' in lot1, lot1
        assert 'Mass treated: No' in lot2, lot2
        pill = pg.locator('.batch-row:has-text("3700") .lot-heifer')
        assert await pill.count() == 1 and (await pill.text_content()).strip() == '♀ 1 heifer', await pill.count()
        assert await pg.locator('.batch-row:has-text("3616") .lot-heifer').count() == 0
        await pg.locator('.batch-row >> nth=1').scroll_into_view_if_needed()
        await shot('n01-lot-mass-yes')
        await pg.locator('.batch-row >> nth=0').scroll_into_view_if_needed()
        await shot('n02-lot-mass-no')
        await pg.locator('.batch-row:has-text("3700")').screenshot(path=f'{OUT}/n02b-lot-heifer.png')

        # --- Doctor: tag, Enter -> diagnosis; tap diagnosis -> temp box focused; "4.2" -> treatment; tap -> Save ---
        await blur(); await pg.wait_for_timeout(100); await pg.click('nav >> text=Doctor'); await pg.wait_for_timeout(300)
        await pg.click('#tagNum')
        await pg.type('#tagNum', '3630')
        await pg.press('#tagNum', 'Enter'); await pg.wait_for_timeout(900)
        top = await pg.evaluate(TOP, '[data-step="diagnosis"]')
        print('diagnosis card after tag Enter:', top)
        assert 40 < top[0] < 140, top
        await shot('n03-after-tag')

        await pg.click('.chip:has-text("Respiratory")'); await pg.wait_for_timeout(900)
        assert await pg.evaluate('document.activeElement.id') == 'temp', 'temp box not focused'
        top = await pg.evaluate(TOP, '[data-step="temp"]')
        print('temp card after diagnosis:', top)
        assert 40 < top[0] < 140, top
        await shot('n04-after-diagnosis')

        await pg.type('#temp', '4.2', delay=120); await pg.wait_for_timeout(1900)
        assert await pg.input_value('#temp') == '104.2'
        assert await pg.evaluate('document.activeElement.id') != 'temp', 'temp still focused'
        top = await pg.evaluate(TOP, '[data-step="treatment"]')
        print('treatment card after 4.2:', top)
        assert 40 < top[0] < 140, top
        hint = await pg.text_content('#treatHint')
        print('treatment hint:', hint)
        await shot('n05-after-temp')

        await pg.click('[data-step="treatment"] .chip:has-text("Draxxin")'); await pg.wait_for_timeout(900)
        box = await pg.evaluate(TOP, '[data-step="save"]')
        print('save row after treatment:', box)
        assert box[1] <= box[2] and box[0] > 0, box
        await shot('n06-after-treatment')

        # A typed digit that isn't a whole reading yet doesn't move anything.
        await pg.click('.btn.ghost:has-text("Clear")'); await pg.wait_for_timeout(300)
        await pg.click('#temp'); await pg.type('#temp', '10'); await pg.wait_for_timeout(1300)
        assert await pg.evaluate('document.activeElement.id') == 'temp'
        # Tapping a chip while typing the tag doesn't jump anywhere extra.
        await pg.click('.btn.ghost:has-text("Clear")'); await pg.wait_for_timeout(300)
        await pg.evaluate('window.scrollTo(0, 0)')
        await pg.click('#tagNum'); await pg.type('#tagNum', '3631')
        await pg.click('.chip:has-text("No temp")'); await pg.wait_for_timeout(900)
        top = await pg.evaluate(TOP, '[data-step="treatment"]')
        print('treatment card after No temp (diagnosis still blank, earlier in the form):', top)

        print('errors:', errs)
        assert not errs, errs
        await b.close()

asyncio.run(main())
