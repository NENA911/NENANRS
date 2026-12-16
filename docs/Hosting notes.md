# Next.js Website: AWS Hosting & DNS Architecture Summary

This document outlines the technical architecture, hosting choices, and DNS routing strategy for the Next.js website (`://example.com`).

---

## 1. Core Architecture Selection
The website will be hosted using **AWS Amplify Hosting (Gen 2)**.

### Why AWS Amplify Was Chosen
* **On-Demand Server-Side Rendering (SSR):** Because the website's pages are computed dynamically on demand (rather than being flat, pre-built static files), standard static storage like Amazon S3 is not viable. AWS Amplify automatically provisions serverless compute layers (**AWS Lambda**) to execute the Next.js backend code.
* **Free Tier & Low Cost:** AWS Amplify provides a generous free tier for the first 12 months (15 GB data transfer and 1,000 build minutes per month). Because serverless compute scales down to zero when there is no traffic, a low-usage site will cost **$0** during idle periods. If the free tier is ever exceeded, costs typically remain between **$1 to $2 per month**.
* **Zero Infrastructure Management:** AWS completely manages the underlying servers, operating systems, firewalls, and scaling. There are no virtual servers (EC2) or containers (ECS) to maintain, patch, or monitor.
* **Automated Git Deployments (CI/CD):** Amplify connects directly to the project's Git repository. Pushing code to the production branch automatically triggers a secure build and deploy cycle, making updates seamless.
* **The Serverless "Cold Start" Trade-off:** Because the site has low usage, the very first visitor after a period of inactivity may experience a 1-to-2 second delay while the serverless environment initializes. Given that the site is important but not mission-critical, this minor delay is an ideal compromise for a free/low-cost setup.

---

## 2. DNS & Domain Routing Strategy

The website will live on a second-level subdomain (`://example.com`). Because the Top-Level Domain (TLD) registrar cannot hand over full DNS control to AWS Route 53, we are utilizing **Manual DNS Configuration** through Amplify's Content Delivery Network (CDN).

### Why Subdomains Simplify DNS
Traditional root domains (`example.com`) suffer from rigid DNS restrictions that require specialized "Alias" records or "CNAME flattening" to point to cloud networks. However, subdomains (`://example.com`) are fully compatible with standard, universal DNS records across all domain registrars worldwide.

### The Required DNS Records
Once the AWS account is accessed, the following two records must be added to the TLD's existing DNS manager to complete the setup.

#### Record 1: SSL Ownership Verification (TXT Record)
Before AWS issues a secure HTTPS certificate, it must verify ownership of the subdomain. AWS Amplify will generate a unique validation string.
* **Type:** `TXT`
* **Host/Name:** `_amplify.site` *(Note: Depending on the registrar, this may need to be entered as the full string `_amplify.://example.com`)*
* **Value/Target:** `[Unique AWS Validation String Provided in Console]`

#### Record 2: Traffic Routing (CNAME Record)
Once the SSL certificate is validated, AWS Amplify routes all traffic through its global edge caching network. A CNAME record maps the friendly subdomain directly to this dynamic network endpoint. **Do not use static IP addresses (A Records), as cloud infrastructure IPs rotate frequently and will break the site.**
* **Type:** `CNAME`
* **Host/Name:** `site` *(or `://example.com` depending on registrar requirements)*
* **Value/Target:** `[Unique Amplify URL provided in console, e.g., xxx.cloudfront.net]`
* **TTL:** `Standard / 1 Hour (3600 seconds)`

---

## 3. Operations & Maintenance Commitments
* **SSL Certificates:** Managed, provisioned, and automatically renewed for free by AWS.
* **Downtime Risks:** In the event of a catastrophic regional AWS outage, recovery is automated by AWS. No manual developer server intervention is required to restore the website once AWS infrastructure stabilizes.
