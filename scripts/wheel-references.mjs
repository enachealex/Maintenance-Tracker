// [JPEG basename, source, visible wheels from left to right]
// Each wheel is [hub x, hub y, tire radius, rim radius, width / height].
// These hand estimates refer to the 480 px analysis raster, not the original.
export const photos = [
  ["bmw","https://commons.wikimedia.org/wiki/File:BMW_5er_Touring_%28E39%29_side.jpg",[[73,128,31,24,0.75],[322.5,151,34.5,27,0.86]]],
  ["corolla","https://commons.wikimedia.org/wiki/File:Corrolla_XLE_2009_side.jpg",[[112,214,28.5,21,1],[361,212.5,29,21,1]]],
  ["pickup","https://commons.wikimedia.org/wiki/File:Ford_pickup_side.jpg",[[201.5,230,38.5,24,0.7],[411.5,184,26,16.5,0.53]]],
  ["wrangler","https://commons.wikimedia.org/wiki/File:Jeep_Wrangler_%28JK%29_Sahara_side.jpg",[[126,254,50.5,32.5,0.81],[407.5,219,36.5,23,0.74]]],
  ["000046","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/AM%20General%20Hummer%20SUV%202000/000046.jpg",[[187,130,34,18,0.62],[248,144,23,15,0.28]]],
  ["000047","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/AM%20General%20Hummer%20SUV%202000/000047.jpg",[[19,43,7,4,0.7],[55,52,8,5,0.8]]],
  ["000048","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/AM%20General%20Hummer%20SUV%202000/000048.jpg",[]],
  ["000282","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Acura%20TL%20Type-S%202008/000282.jpg",[[54.5,240,27,24.5,0.53],[235.5,252,43,36,0.68]]],
  ["000283","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Acura%20TL%20Type-S%202008/000283.jpg",[[195.5,156,40,32,0.78],[423,158,32,25,0.61]]],
  ["000284","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Acura%20TL%20Type-S%202008/000284.jpg",[[285.5,191,50,39,0.55],[457,124,34,27,0.31]]],
  ["002016","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Audi%20TT%20RS%20Coupe%202012/002016.jpg",[[323,252,56,48,0.28],[400,164,34,28,0.17]]],
  ["002017","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Audi%20TT%20RS%20Coupe%202012/002017.jpg",[]],
  ["002018","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Audi%20TT%20RS%20Coupe%202012/002018.jpg",[[177,145,29,24,0.5],[267,96,22,18,0.4]]],
  ["004511","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Chevrolet%20Corvette%20ZR1%202012/004511.jpg",[[104.5,119,26,21,0.91],[246,86,19,16,0.54]]],
  ["004512","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Chevrolet%20Corvette%20ZR1%202012/004512.jpg",[[42.5,204.5,34,28,0.39],[200,201,54,44,0.55]]],
  ["004513","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Chevrolet%20Corvette%20ZR1%202012/004513.jpg",[[44,208,37,30,0.79],[249,223,42,35,0.65]]],
  ["006665","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Daewoo%20Nubira%20Wagon%202002/006665.jpg",[[264,279,40,28,0.66],[417,266,36,25,0.42]]],
  ["006666","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Daewoo%20Nubira%20Wagon%202002/006666.jpg",[[62,253,40,30,0.29],[193,260,46,32,0.63]]],
  ["006667","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Daewoo%20Nubira%20Wagon%202002/006667.jpg",[[62,89,12,9,0.35],[112,106,19,13,0.48]]],
  ["012246","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Jeep%20Compass%20SUV%202012/012246.jpg",[]],
  ["012247","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Jeep%20Compass%20SUV%202012/012247.jpg",[[80,197,32,22,0.29],[192,245,43,29,0.7]]],
  ["012248","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Jeep%20Compass%20SUV%202012/012248.jpg",[[365,231,46,36,0.32],[411,213,35,27,0.16]]],
  ["015543","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Toyota%204Runner%20SUV%202012/015543.jpg",[[151,107,31,20,0.45],[241,99,24,15,0.36]]],
  ["015544","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Toyota%204Runner%20SUV%202012/015544.jpg",[[49.5,191,32,24,0.5],[272,244,52,38,0.84]]],
  ["015545","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Toyota%204Runner%20SUV%202012/015545.jpg",[[142.5,135.5,23,15,0.68],[231,134,20,13.5,0.48]]],
  ["000533","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Acura%20ZDX%20Hatchback%202012/000533.jpg",[[72.5,229,34,25,0.88],[270.5,249,40,29,0.79]]],
  ["000534","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Acura%20ZDX%20Hatchback%202012/000534.jpg",[]],
  ["000535","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Acura%20ZDX%20Hatchback%202012/000535.jpg",[[329,231,58,43,0.38],[433,209,33,26,0.21]]],
  ["002911","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/BMW%20M6%20Convertible%202010/002911.jpg",[[281,271,53,44,0.42],[403,188,30,25,0.21]]],
  ["002912","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/BMW%20M6%20Convertible%202010/002912.jpg",[[31,179,33,26,0.34],[169,209,44,35,0.48]]],
  ["002913","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/BMW%20M6%20Convertible%202010/002913.jpg",[[158,293,28,21,0.96],[366,287,26,20,0.94]]],
  ["006396","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Chrysler%20300%20SRT-8%202010/006396.jpg",[]],
  ["006397","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Chrysler%20300%20SRT-8%202010/006397.jpg",[[262,245,47,40,0.61],[426,231,38,31,0.38]]],
  ["006398","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Chrysler%20300%20SRT-8%202010/006398.jpg",[[188,232,37,28,0.93],[398,211,29,22,0.64]]],
  ["008300","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Ferrari%20California%20Convertible%202012/008300.jpg",[[217,209,28,22,0.84],[379,180,26,21,0.79]]],
  ["008301","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Ferrari%20California%20Convertible%202012/008301.jpg",[]],
  ["008302","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Ferrari%20California%20Convertible%202012/008302.jpg",[[175,225,40,33,0.94],[353,200,27,21,0.53]]],
  ["011253","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Hyundai%20Genesis%20Sedan%202012/011253.jpg",[[250,173,30,24,0.19],[270,145,20,15,0.15]]],
  ["011254","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Hyundai%20Genesis%20Sedan%202012/011254.jpg",[[297,220,31,25,0.36],[365,203,23,18,0.24]]],
  ["011255","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Hyundai%20Genesis%20Sedan%202012/011255.jpg",[[41,194,35,28,0.37],[210,232,50,40,0.57]]],
  ["013801","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Nissan%20Leaf%20Hatchback%202012/013801.jpg",[[166,229,26,19,0.77],[310,217,21,15,0.57]]],
  ["013802","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Nissan%20Leaf%20Hatchback%202012/013802.jpg",[[215,196,18,14,0.75],[372,200,20,16,0.96]]],
  ["013803","https://huggingface.co/datasets/zededa/stanford-cars/blob/main/stanford-cars/test/Nissan%20Leaf%20Hatchback%202012/013803.jpg",[[46,188,31,23,0.28],[202,224,46,35,0.79]]],
];

export function compare(expected, wheels) {
  const left = expected.slice();
  let matched = 0;
  const errors = [];
  for (const w of wheels) {
    const i = left.findIndex(([x, y, tire]) =>
      Math.hypot(w.x - x, w.y - y) <= Math.max(2.5, tire * 0.08));
    if (i === -1) {
      errors.push(`unexpected hub at (${w.x.toFixed(1)}, ${w.y.toFixed(1)})`);
      continue;
    }
    const [x, , tire, rim, aspect] = left.splice(i, 1)[0];
    const issues = [];
    if (Math.abs(w.r - tire) > Math.max(2, tire * 0.1)) issues.push('tire');
    if (Math.abs(w.rimRadius - rim) > Math.max(2, rim * 0.1)) issues.push('rim');
    if (Math.abs(w.widthRatio - aspect) > 0.12) issues.push('angle');
    if (issues.length) errors.push(`check ${issues.join(' and ')} at x=${x}`);
    else matched++;
  }
  return { matched, missed: left.length, missingIndices: left.map(w => expected.indexOf(w)), errors };
}
