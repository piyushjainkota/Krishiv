import {NextRequest,NextResponse} from 'next/server';
import {appUrl,cookieOptions,createOwnerSession,googleClient,OAUTH_COOKIE,SESSION_COOKIE,verified} from '@/server/auth';
import {saveGmailToken} from '@/server/gmail';
export const runtime='nodejs';
export async function GET(req:NextRequest){
  if(process.env.GOOGLE_LOGIN_ENABLED!=='true')return new Response('Use your in-app username and password.',{status:404});
  try{
    const stored=verified(req.cookies.get(OAUTH_COOKIE)?.value||'');
    if(req.nextUrl.searchParams.get('state')!==stored.state)throw new Error('State mismatch');
    const code=req.nextUrl.searchParams.get('code');if(!code)throw new Error('Missing authorization');
    const {tokens}=await googleClient().getToken({code,codeVerifier:stored.verifier});
    if(!tokens.id_token)throw new Error('Missing identity');
    const token=await createOwnerSession(tokens.id_token);
    if(stored.mail){if(!tokens.refresh_token)throw new Error('Offline email authorization was not returned.');await saveGmailToken(tokens.refresh_token);}
    const response=NextResponse.redirect(appUrl()+'/platform');
    response.cookies.set(SESSION_COOKIE,token,{...cookieOptions(),maxAge:12*3600});
    response.cookies.set(OAUTH_COOKIE,'',{...cookieOptions(),maxAge:0});return response;
  }catch{
    const response=new NextResponse('Sign-in could not be completed. Return to the app and sign in using the business owner’s Google account.',{status:401});
    response.cookies.set(OAUTH_COOKIE,'',{...cookieOptions(),maxAge:0});return response;
  }
}
