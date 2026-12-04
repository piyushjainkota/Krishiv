export async function unifiedSignOut(){
  try{await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});}finally{
    sessionStorage.removeItem('krishiv-session');
    for(const key of Object.keys(localStorage))if(key.startsWith('krishiv-unified:'))localStorage.removeItem(key);
    window.location.assign('/platform');
  }
}
