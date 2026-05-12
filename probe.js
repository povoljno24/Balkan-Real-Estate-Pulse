const puppeteer = require('puppeteer');
const fs = require('fs');

async function probe() {
    console.log("🚀 Probing Nekretnine.rs...");
    
    const browser = await puppeteer.launch({
        headless: 'new', 
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36');

    try {
        await page.goto('https://www.nekretnine.rs/stambeni-objekti/stanovi/izdavanje-prodaja/prodaja/grad/beograd/lista/po-stranici/10/', { waitUntil: 'networkidle2', timeout: 60000 });
        console.log("✅ Page loaded successfully.");
        
        const html = await page.content();
        fs.writeFileSync('nekretnine_dump.html', html);
        console.log("📄 Saved HTML to nekretnine_dump.html");

    } catch (error) {
        console.error("❌ Error:", error.message);
    } finally {
        await browser.close();
    }
}

probe();
