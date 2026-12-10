// Vérifie la signature S3 de supabase/functions/album/index.ts avec les exemples officiels d'AWS (Signature Version 4).
// Lancer depuis la racine : node --experimental-strip-types tests/album/t_signature.mjs
import { presigner, requeteBucket, regleCors } from '../../supabase/functions/album/index.ts';
const AWS = { endpoint: 'https://s3.amazonaws.com', region: 'us-east-1', bucket: 'examplebucket', cle: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const quand = new Date('2013-05-24T00:00:00Z');
let ok = true; const v = (n, c) => { console.log((c ? 'OK  ' : 'ÉCHEC ') + n); ok = ok && c; };
// 1. lien présigné GET (exemple « Query string authentication » d'AWS)
const u = presigner(AWS, 'GET', 'test.txt', 86400, quand, true);
v('lien GET présigné (exemple AWS)', u.endsWith('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'));
v('lien : hôte et chemin', u.startsWith('https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host'));
// 2. requête signée dans les en-têtes sur le bucket (exemple « GET Bucket Lifecycle » d'AWS)
let vu = null; await requeteBucket(AWS, 'GET', 'lifecycle', '', quand, true, async (url, o) => { vu = { url, o }; return new Response(''); });
v('requête bucket signée (exemple AWS)', /Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543$/.test(vu.o.headers.Authorization));
v('requête bucket : adresse', vu.url === 'https://examplebucket.s3.amazonaws.com/?lifecycle');
// 3. chemin style « path » (Infomaniak) et clés de l'album
const IK = { endpoint: 'https://s3.gva1.infomaniak.cloud', region: 'gva1', bucket: 'souvenirs', cle: 'K', secret: 'S' };
const p = presigner(IK, 'PUT', 's/ab12cd/f1.jpg', 3600, quand);
v('Infomaniak : adresse en style path', p.startsWith('https://s3.gva1.infomaniak.cloud/souvenirs/s/ab12cd/f1.jpg?X-Amz-Algorithm=') && p.includes('%2Fgva1%2Fs3%2Faws4_request'));
// 4. PUT ?cors : MD5 et corps
await requeteBucket(IK, 'PUT', 'cors', regleCors(), quand, false, async (url, o) => { vu = { url, o }; return new Response(''); });
v('PUT cors : adresse, MD5, signés', vu.url === 'https://s3.gva1.infomaniak.cloud/souvenirs?cors' && vu.o.headers['content-md5'] && /SignedHeaders=content-md5;content-type;host;x-amz-content-sha256;x-amz-date/.test(vu.o.headers.Authorization));
v('règle CORS : origines et Range exposé', regleCors().includes('<AllowedOrigin>https://gottonic.github.io</AllowedOrigin>') && regleCors().includes('Content-Range'));
// 5. liste des fichiers (place) : paramètres triés et encodés dans l'adresse et la signature
await requeteBucket(IK, 'GET', { 'list-type': '2', 'max-keys': '1000', 'continuation-token': 'a/b=+' }, '', quand, false, async (url, o) => { vu = { url, o }; return new Response(''); });
v('liste : adresse avec paramètres triés', vu.url === 'https://s3.gva1.infomaniak.cloud/souvenirs?continuation-token=a%2Fb%3D%2B&list-type=2&max-keys=1000', vu.url);
process.exit(ok ? 0 : 1);
