import { tool } from "langchain";
import * as z from "zod";
import { getIndividualPropertyLinks } from "./link-extractor";

// 1. Serper Search Tool
export const searchRealEstateTool = tool(
  async ({ bhk, city }) => {
    const query = `${bhk} BHK sale in ${city}`;
    console.log(`\n[Tool] Calling Serper API for: "${query}"...`);
    
    if (!process.env.SERPER_API_KEY) {
      return "Error: SERPER_API_KEY environment variable is missing.";
    }

    try {
      const response = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": process.env.SERPER_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ q: query }),
      });
      
      const data = await response.json();
      
      const topResults = data.organic?.slice(0, 2) || [];
      console.log(`\n[Log] Searched for: "${query}"`);
      console.log(`[Log] Picked ${topResults.length} listing URLs from Serper API and they are:`);
      topResults.forEach((r: any, index: number) => {
        console.log(`  ${index + 1}. ${r.link}`);
      });

      const snippets = topResults.map((r: any) => `- ${r.title}: ${r.snippet}\n  Link: ${r.link}`);
      return snippets.length > 0 ? snippets.join("\n") : "No results found.";
    } catch (error: any) {
      return `Error calling Serper API: ${error.message}`;
    }
  },
  {
    name: "search_real_estate",
    description: "Search the web for real estate properties for sale. Returns search snippets and URLs.",
    schema: z.object({ 
      bhk: z.number().describe("The number of bedrooms (BHK), e.g., 2, 3"), 
      city: z.string().describe("The city to search in, e.g., 'Bangalore'")
    }),
  }
);

// 2. Link Discovery Tool (The new step)
export const discoverLinksTool = tool(
  async ({ listingUrl }) => {
    console.log(`\n[Log] Finding detailed pages for listing page: ${listingUrl}`);
    const links = await getIndividualPropertyLinks(listingUrl);
    
    if (links.length === 0) {
      console.log(`[Log] No detail pages found on this listing.`);
      return "No individual property links found on this page.";
    }
    
    console.log(`[Log] Found the following Detail URLs:`);
    links.forEach((l, index) => {
      console.log(`  Detail URL ${index + 1}: ${l}`);
    });

    return `Found ${links.length} property detail links:\n${links.map(l => `- ${l}`).join("\n")}`;
  },
  {
    name: "discover_property_links",
    description: "Extract individual property detail URLs from an aggregator search results listing page URL (like MagicBricks or 99acres).",
    schema: z.object({
      listingUrl: z.string().url().describe("The URL of the search results page to scan.")
    }),
  }
);

// 3. Detail Scraper Tool (Mocked for testing in this folder)
export const scrapePropertyTool = tool(
  async ({ detailUrl }) => {
    console.log(`\n[Log] Detail page fetched: ${detailUrl}`);
    
    // In your actual app, you will import { processUrl } from "@/features/property-extraction/scraper"
    // For this isolated test environment, we just mock the success response.
    await new Promise(resolve => setTimeout(resolve, 2000)); // Simulate scrape time

    const mockResult = {
      propertyTitle: "Luxury 3 BHK Apartment",
      price: "₹2.5 Cr",
      carpetArea: "1500 sqft Carpet Area",
      location: "Whitefield, Bangalore",
    };
    
    return `Successfully scraped property details:\n${JSON.stringify(mockResult, null, 2)}`;
  },
  {
    name: "scrape_property_details",
    description: "Scrape complete structured data (price, area, amenities) from an INDIVIDUAL property detail URL.",
    schema: z.object({
      detailUrl: z.string().url().describe("The specific property detail URL to scrape.")
    })
  }
);
