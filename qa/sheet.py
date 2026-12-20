from PIL import Image,ImageDraw
import sys,json,pathlib
p=pathlib.Path('qa')
nums=list(map(int,sys.argv[1:]))
out=Image.new('RGB',(960,((len(nums)+3)//4)*175),'#333333')
draw=ImageDraw.Draw(out)
for i,n in enumerate(nums):
 x=i%4*240;y=i//4*175
 if not (p/f'{n}.json').exists():continue
 r=json.loads((p/f'{n}.json').read_text(encoding='utf8'))
 if (p/f'{n}.jpg').exists():out.paste(Image.open(p/f'{n}.jpg').resize((238,154)),(x,y))
 draw.text((x,y+155),str(n)+' '+r['title']+(' *' if r.get('clicked') else ''),fill='white')
 if r.get('problem') or r['errors'] or r.get('clicked'):print(n,str(r.get('problem',''))[:42],str(r['errors'])[:100],r.get('clicked',''))
out.save(p/'sheet.jpg',quality=88)
