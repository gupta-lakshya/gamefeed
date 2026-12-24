// Keep automated UI test activity out of the configured Neon database.
module.exports=async function mockCommunity(page){
  const requests=[];
  await page.route('**/api/community',route=>{
    const body=route.request().postDataJSON();
    requests.push(body);
    return route.fulfill({json:body.action==='read'?{players:0,stats:{},games:{}}:{saved:true,reset:true}});
  });
  return requests;
};
