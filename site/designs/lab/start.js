if(/^[1-5]$/.test(params.get('pack')))openPack(Number(params.get('pack'))-1)
else {draw();if(params.get('gallery')==='1')choose()}
