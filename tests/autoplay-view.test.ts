import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {playbackView} from '../src/playback-view.ts';
import type {Snapshot,Track} from '../server/types.ts';

test('musik otomatis ditandai sendiri; request menunggu tetap dalam antrean',()=>{
  const track:Track={uri:'spotify:track:idle',title:'Lagu latar',artist:'Artis',album:'Album',image:'',durationMs:200000,url:'https://open.spotify.com/track/idle'};
  const waiting={...track,id:'request',requester:'Peminta',source:'web' as const,status:'queued' as const,createdAt:1,startedAt:null,positionMs:0,error:''};
  const snapshot={current:null,autoplayCurrent:track,queue:[waiting],playback:{connected:true,paused:false,positionMs:500,updatedAt:Date.now(),durationMs:track.durationMs,volume:70},spotifyPlayback:{current:track,queue:[],observedAt:Date.now(),paused:false,positionMs:500,durationMs:track.durationMs,deviceId:'browser',volume:70}} as unknown as Snapshot;
  const view=playbackView(snapshot);
  assert.equal(view.autoplayCurrent?.requester,'Musik otomatis');
  assert.equal(view.current?.title,track.title);
  assert.equal(view.externalCurrent,null);
  assert.deepEqual(view.queue,[waiting]);
  assert.equal(view.hasPlayback,true);
});
