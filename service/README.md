# YourFeed service

A small Cloudflare Worker that does the few things a browser can't: read feeds from other websites, find a site's feed, and look up YouTube channels. It never relays web pages, only answers the YourFeed website and app, and caps every answer at 5 MB.

Deployment is done by hand in Cloudflare (paste `worker.js`).
