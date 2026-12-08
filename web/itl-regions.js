/* UK region codes (ITL, formerly NUTS) that notices give as their place: name, and for the smaller ones an approximate
   centre and how far the area reaches (km). One table for the page (names instead of codes, client re-test E2) and for the
   server's distance filter (tender_app/notice_distance.py reads the JSON between the markers, C1). */
(function (root) {
  const ITL_REGIONS = /*ITL-JSON*/{
  "UKC":["North East England"],
  "UKD":["North West England"],
  "UKE":["Yorkshire and the Humber"],
  "UKF":["East Midlands"],
  "UKG":["West Midlands"],
  "UKH":["East of England"],
  "UKI":["London"],
  "UKJ":["South East England"],
  "UKK":["South West England"],
  "UKL":["Wales"],
  "UKM":["Scotland"],
  "UKN":["Northern Ireland"],
  "UKC1":["Tees Valley and Durham",54.62,-1.45,40],
  "UKC2":["Northumberland and Tyne and Wear",55.15,-1.9,55],
  "UKD1":["Cumbria",54.55,-3.05,55],
  "UKD3":["Greater Manchester",53.5,-2.3,22],
  "UKD4":["Lancashire",53.85,-2.6,40],
  "UKD6":["Cheshire",53.2,-2.6,30],
  "UKD7":["Merseyside",53.42,-2.95,18],
  "UKE1":["East Yorkshire and Northern Lincolnshire",53.75,-0.5,40],
  "UKE2":["North Yorkshire",54.15,-1.35,65],
  "UKE3":["South Yorkshire",53.47,-1.3,25],
  "UKE4":["West Yorkshire",53.76,-1.65,25],
  "UKF1":["Derbyshire and Nottinghamshire",53.1,-1.3,45],
  "UKF2":["Leicestershire, Rutland and Northamptonshire",52.5,-0.95,45],
  "UKF3":["Lincolnshire",53.1,-0.2,60],
  "UKG1":["Herefordshire, Worcestershire and Warwickshire",52.2,-2.1,50],
  "UKG2":["Shropshire and Staffordshire",52.75,-2.4,45],
  "UKG3":["West Midlands",52.49,-1.9,20],
  "UKH1":["East Anglia",52.4,0.6,80],
  "UKH2":["Bedfordshire and Hertfordshire",51.9,-0.35,35],
  "UKH3":["Essex",51.77,0.57,35],
  "UKI3":["Inner London West",51.5,-0.17,8],
  "UKI4":["Inner London East",51.52,-0.05,10],
  "UKI5":["Outer London East and North East",51.56,0.08,16],
  "UKI6":["Outer London South",51.37,-0.12,15],
  "UKI7":["Outer London West and North West",51.55,-0.35,16],
  "UKJ1":["Berkshire, Buckinghamshire and Oxfordshire",51.65,-1.0,50],
  "UKJ2":["Surrey, East and West Sussex",51.0,-0.25,55],
  "UKJ3":["Hampshire and Isle of Wight",50.95,-1.25,45],
  "UKJ4":["Kent",51.23,0.72,45],
  "UKK1":["Gloucestershire, Wiltshire and Bristol",51.55,-2.2,55],
  "UKK2":["Dorset and Somerset",50.95,-2.6,55],
  "UKK3":["Cornwall and Isles of Scilly",50.4,-4.9,55],
  "UKK4":["Devon",50.75,-3.8,55],
  "UKL1":["West Wales and the Valleys",51.9,-4.0,110],
  "UKL2":["East Wales",52.3,-3.2,90],
  "UKM5":["North Eastern Scotland",57.2,-2.4,55],
  "UKM6":["Highlands and Islands",57.6,-5.0,200],
  "UKM7":["Eastern Scotland",56.2,-3.3,70],
  "UKM8":["West Central Scotland",55.85,-4.3,30],
  "UKM9":["Southern Scotland",55.3,-3.6,90],
  "UKN0":["Northern Ireland",54.65,-6.7,90],
  "UKJ11":["Berkshire",51.45,-1.0,25],
  "UKJ12":["Milton Keynes",52.04,-0.76,12],
  "UKJ13":["Buckinghamshire",51.75,-0.8,28],
  "UKJ14":["Oxfordshire",51.76,-1.28,30],
  "UKJ21":["Brighton and Hove",50.83,-0.15,8],
  "UKJ22":["East Sussex",50.93,0.26,30],
  "UKJ25":["West Surrey",51.25,-0.6,20],
  "UKJ26":["East Surrey",51.25,-0.2,18],
  "UKJ27":["West Sussex (South West)",50.85,-0.65,20],
  "UKJ28":["West Sussex (North East)",51.05,-0.25,18],
  "UKJ31":["Portsmouth",50.8,-1.08,6],
  "UKJ32":["Southampton",50.91,-1.4,8],
  "UKJ34":["Isle of Wight",50.69,-1.3,15],
  "UKJ35":["South Hampshire",50.88,-1.2,20],
  "UKJ36":["Central Hampshire",51.1,-1.3,25],
  "UKJ37":["North Hampshire",51.25,-1.1,20],
  "UKJ41":["Medway",51.39,0.53,10],
  "UKJ43":["Kent Thames Gateway",51.4,0.55,20],
  "UKJ44":["East Kent",51.22,1.2,22],
  "UKJ45":["Mid Kent",51.25,0.65,18],
  "UKJ46":["West Kent",51.22,0.27,18],
  "UKH11":["Peterborough",52.57,-0.24,12],
  "UKH12":["Cambridgeshire",52.3,0.1,35],
  "UKH14":["Suffolk",52.19,1.0,40],
  "UKH15":["Norwich and East Norfolk",52.65,1.4,25],
  "UKH16":["North and West Norfolk",52.75,0.75,30],
  "UKH17":["Breckland and South Norfolk",52.5,1.0,25],
  "UKH21":["Luton",51.88,-0.42,6],
  "UKH23":["Hertfordshire",51.81,-0.22,25],
  "UKH24":["Bedford",52.14,-0.47,12],
  "UKH25":["Central Bedfordshire",51.98,-0.45,20],
  "UKH31":["Southend-on-Sea",51.54,0.71,7],
  "UKH32":["Thurrock",51.49,0.35,10],
  "UKH34":["Essex Haven Gateway",51.88,1.0,20],
  "UKH35":["West Essex",51.75,0.15,18],
  "UKH36":["Heart of Essex",51.72,0.5,18],
  "UKH37":["Essex Thames Gateway",51.58,0.55,15],
  "UKI31":["Camden and City of London",51.53,-0.13,4],
  "UKI32":["Westminster",51.51,-0.15,3],
  "UKI33":["Kensington and Chelsea and Hammersmith and Fulham",51.49,-0.21,4],
  "UKI34":["Wandsworth",51.45,-0.19,4],
  "UKI41":["Hackney and Newham",51.54,-0.03,5],
  "UKI42":["Tower Hamlets",51.52,-0.03,4],
  "UKI43":["Haringey and Islington",51.57,-0.11,5],
  "UKI44":["Lewisham and Southwark",51.46,-0.05,6],
  "UKI45":["Lambeth",51.46,-0.12,4],
  "UKI51":["Bexley and Greenwich",51.46,0.1,7],
  "UKI52":["Barking and Dagenham and Havering",51.56,0.18,9],
  "UKI53":["Redbridge and Waltham Forest",51.58,0.03,6],
  "UKI54":["Enfield",51.65,-0.08,6],
  "UKI61":["Bromley",51.37,0.05,8],
  "UKI62":["Croydon",51.36,-0.09,6],
  "UKI63":["Merton, Kingston upon Thames and Sutton",51.39,-0.24,7],
  "UKI71":["Barnet",51.62,-0.21,6],
  "UKI72":["Brent",51.56,-0.27,4],
  "UKI73":["Ealing",51.51,-0.31,5],
  "UKI74":["Harrow and Hillingdon",51.56,-0.4,9],
  "UKI75":["Hounslow and Richmond upon Thames",51.45,-0.34,7]
}/*ITL-JSON-END*/;
  /* The name of a code, from the most detailed level the table has: "UKI31" (not listed) -> "Inner London West" (UKI3). */
  function codeName(code, broad) {
    let c = String(code || "").toUpperCase().replace(/-/g, "");
    if (broad && c.length > 4) c = c.slice(0, 4); // after a place: "Basildon, UKH37" -> "Basildon, Essex"
    for (; c.length >= 3; c = c.slice(0, -1)) if (ITL_REGIONS[c]) return ITL_REGIONS[c][0];
    return "";
  }
  /* "UKJ44" or "UKJ44 - East Kent" -> "East Kent"; codes inside a place line are named too (TF-R4, E2):
     "Basildon, UKH37" -> "Basildon, Essex", "County Hall, Maidstone, UK-J4" -> "County Hall, Maidstone, Kent".
     Anything else as it came. */
  const CODE_RE = /\bUK-?([C-N](?:[0-9][0-9A-Z]{0,2})?)\b/g;
  function itlName(text) {
    const str = String(text || "");
    const m = /^\s*(UK-?[C-N][0-9A-Z]{0,3})\s*(?:-\s*(.*))?$/.exec(str);
    if (m) {
      const own = (m[2] || "").trim();
      if (own) return own;
      return codeName(m[1]) || m[1].toUpperCase();
    }
    if (!CODE_RE.test(str)) return str.trim();
    CODE_RE.lastIndex = 0;
    const seen = str.toLowerCase();
    const out = str.replace(CODE_RE, (whole, code) => {
      const name = codeName("UK" + code, true);
      if (!name) return whole;
      return seen.includes(name.toLowerCase()) ? "" : name; // "Kent, UKJ4" -> "Kent"
    });
    return out.replace(/\s*[,;]\s*(?=[,;]|$)/g, "").replace(/^\s*[,;]\s*/, "").replace(/\s{2,}/g, " ").trim();
  }
  root.ITL_REGIONS = ITL_REGIONS;
  root.itlName = itlName;
  if (typeof module !== "undefined" && module.exports) module.exports = { ITL_REGIONS, itlName, codeName };
})(typeof window !== "undefined" ? window : globalThis);
