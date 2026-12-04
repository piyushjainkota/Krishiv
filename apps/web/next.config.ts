import type {NextConfig} from 'next';
const nextConfig:NextConfig={
 distDir:process.env.NEXT_DIST_DIR||'.next',
 serverExternalPackages:['pdfkit'],
 outputFileTracingIncludes:{'/*':['./vendor/**/*','./modules/**/*']},
 async redirects(){return [{source:'/hub',destination:'/platform',permanent:false},{source:'/handoff',destination:'/lot-transfers',permanent:false}];},
 async headers(){return [
 {source:'/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'Referrer-Policy',value:'same-origin'},{key:'X-Frame-Options',value:'SAMEORIGIN'}]},
 ...['/api/:path*','/workspace','/platform','/processing','/dispatch','/lot-transfers','/settings','/users','/setup','/account','/auth/:path*'].map(source=>({source,headers:[{key:'Cache-Control',value:'private, no-store'},{key:'X-Robots-Tag',value:'noindex, nofollow'}]}))
 ];}
};
export default nextConfig;
