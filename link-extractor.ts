import { chromium } from "playwright-core";
import { z } from "zod";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

export async function getIndividualPropertyLinks(listingUrl: string): Promise<string[]> {
  console.log(`\n[Link Discovery] Visiting listing URL: ${listingUrl}`);
  
  // 1. Launch Playwright
  // Note: Since you are using playwright-core, you may need to specify executablePath 
  // if you haven't installed the browsers via playwright. E.g. executablePath: '/path/to/chrome'
  const browser = await chromium.launch({
    headless: true,
    channel: "chrome", // Try to use local chrome if playwright browsers aren't installed
  });
  
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
  });
  
  const page = await context.newPage();
  
  try {
    // 2. Go to the Serper listing URL
    await page.goto(listingUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    
    // Quick random delay to mimic human behavior
    await page.waitForTimeout(Math.floor(Math.random() * 2000) + 1000);

    // 3. Extract ALL links from the page with their text
    const extractedLinks = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      return anchors
        .map(a => ({
          href: a.href,
          text: a.innerText?.trim().replace(/\n/g, ' ') || ""
        }))
        .filter(link => link.href && link.href.startsWith('http'))
        // Basic noise filtering: remove obvious junk
        .filter(link => !link.href.toLowerCase().includes('javascript:') && 
                        !link.href.toLowerCase().includes('mailto:') &&
                        link.text.length > 5); // Ignore empty links or icon links
    });
    
    await browser.close();

    console.log(`[Link Discovery] Found ${extractedLinks.length} raw links. Passing to LangChain for filtering...`);

    // 4. Use LangChain to find the actual property cards
    const apiKey = process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    if (!apiKey) {
      console.error("[Link Discovery] GOOGLE_API_KEY missing.");
      return [];
    }

    const llm = new ChatGoogleGenerativeAI({
      model: "gemini-3.5-flash",
      apiKey: apiKey,
    });

    const schema = z.object({
      propertyUrls: z.array(z.string().url()).describe("Array of up to 3 individual property detail URLs"),
    });

    const structuredLlm = llm.withStructuredOutput(schema, { 
      name: "extract_property_urls",
      includeRaw: true 
    });

    // We stringify the list to pass to the prompt
    const linksText = extractedLinks.map((l: { text: string; href: string }, i: number) => `[${i}] ${l.text} -> ${l.href}`).join("\n");

    const prompt = `
      You are an expert real estate data parser.
      I am giving you a raw list of links scraped from a real estate search results page.
      
      TASK: 
      Find EXACTLY up to 3 URLs that point to INDIVIDUAL property detail pages.
      
      RULES:
      1. IGNORE search pages, pagination links, "contact us", "about", or privacy policy links.
      2. A property detail page usually has a specific property description in the text (e.g. "3 BHK Flat in X locality") and a long URL path often containing an ID or detailed slug.
      3. Return ONLY the URLs.
      
      RAW LINKS:
      ${linksText.slice(0, 4000)}
    `;

    const response = await structuredLlm.invoke(prompt);
    
    // Log token usage
    const rawMessage = response.raw as any;
    const usage = rawMessage.usage_metadata || rawMessage.response_metadata?.tokenUsage;
    if (usage) {
      console.log(
        `[Token Usage] Gemini consumed -> Input: ${usage.input_tokens || usage.promptTokens}, Output: ${usage.output_tokens || usage.completionTokens}, Total: ${usage.total_tokens || usage.totalTokens} tokens`,
      );
    }
    
    let propertyUrls = response.parsed?.propertyUrls || [];
    
    // Hardcode to exactly 3 detail pages max
    propertyUrls = propertyUrls.slice(0, 3);

    console.log(`[Link Discovery] LangChain successfully filtered to ${propertyUrls.length} detail pages.`);
    return propertyUrls;

  } catch (error: any) {
    console.error(`[Link Discovery] Failed: ${error.message}`);
    await browser.close().catch(() => {});
    return [];
  }
}
