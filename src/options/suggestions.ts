// Sites offered in Site access (user, 2026-12-24). Nothing here is on until the reader adds it and Chrome allows it.
// Each was checked on 24 Dec 2026: its articles open cleanly in Reader View. "*." takes in every address under the site,
// for places where each blog or language has its own (name.substack.com). A blog on its own domain is added by itself.
export interface Suggestion { host: string; name: string; note?: string }

export const SUGGESTIONS: { group: string; sites: Suggestion[] }[] = [
  { group: 'Reference', sites: [
    { host: '*.wikipedia.org', name: 'Wikipedia', note: 'Every language' },
    { host: 'plato.stanford.edu', name: 'Stanford Encyclopedia of Philosophy' },
    { host: 'ourworldindata.org', name: 'Our World in Data' },
  ] },
  { group: 'Blogs and newsletters', sites: [
    { host: '*.substack.com', name: 'Substack', note: 'Newsletters on substack.com' },
    { host: '*.medium.com', name: 'Medium', note: 'Blogs on medium.com' },
    { host: '*.wordpress.com', name: 'WordPress.com', note: 'Blogs on wordpress.com' },
    { host: 'dev.to', name: 'DEV Community' },
  ] },
  { group: 'News', sites: [
    { host: 'www.bbc.com', name: 'BBC' },
    { host: 'www.theguardian.com', name: 'The Guardian' },
    { host: 'www.npr.org', name: 'NPR' },
    { host: 'apnews.com', name: 'AP News' },
    { host: 'arstechnica.com', name: 'Ars Technica' },
  ] },
  { group: 'Science and ideas', sites: [
    { host: 'theconversation.com', name: 'The Conversation' },
    { host: 'aeon.co', name: 'Aeon' },
    { host: 'www.quantamagazine.org', name: 'Quanta Magazine' },
    { host: 'www.smithsonianmag.com', name: 'Smithsonian Magazine' },
  ] },
];
