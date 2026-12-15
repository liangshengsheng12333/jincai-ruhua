const params=new URLSearchParams(location.hash.slice(1));
const status=document.getElementById('status');
const image=document.getElementById('art');
const zoom=document.getElementById('zoom');
const save=document.getElementById('save');
try {
  // Take ownership in this tab so edits or restarts in the workbench cannot revoke this copy.
  const source=new URL(params.get('image'));
  if (source.protocol!=='blob:' || source.origin!==location.origin) throw new Error('图片来源无效');
  const response=await fetch(source);
  const blob=await response.blob();
  if (!response.ok || blob.type!=='image/png' || !blob.size) throw new Error('作品卡不可用');
  const imageUrl=URL.createObjectURL(blob);
  image.src=imageUrl;
  await image.decode();
  if (image.naturalWidth!==1600 || image.naturalHeight!==2000) throw new Error('作品卡尺寸无效');
  save.href=imageUrl;
  save.download=params.get('file')||'津彩入画_作品卡.png';
  status.hidden=true;
  zoom.hidden=save.hidden=false;
  zoom.addEventListener('click',()=>zoom.setAttribute('aria-pressed',String(zoom.getAttribute('aria-pressed')!=='true')));
} catch {
  status.textContent='这张预览已失效，请返回成画页重新保存作品卡。';
}
