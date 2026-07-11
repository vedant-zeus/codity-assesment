const fs = require('fs');
const path = require('path');

function walkDir(dir, callback) {
  fs.readdirSync(dir).forEach(f => {
    let dirPath = path.join(dir, f);
    let isDirectory = fs.statSync(dirPath).isDirectory();
    isDirectory ? walkDir(dirPath, callback) : callback(dirPath);
  });
}

walkDir('d:/codity/packages/frontend/src', function(filePath) {
  if (filePath.endsWith('.tsx') || filePath.endsWith('.ts')) {
    let content = fs.readFileSync(filePath, 'utf8');
    
    // Backgrounds
    content = content.replace(/bg-slate-900\/[0-9]+/g, 'bg-surface-50');
    content = content.replace(/bg-slate-800\/[0-9]+/g, 'bg-surface-100');
    content = content.replace(/bg-slate-900/g, 'bg-surface-50');
    content = content.replace(/bg-slate-950/g, 'bg-surface-50');
    content = content.replace(/bg-slate-800/g, 'bg-surface-100');
    content = content.replace(/bg-slate-700\/[0-9]+/g, 'bg-surface-200');
    content = content.replace(/bg-slate-700/g, 'bg-surface-200');
    
    // Text
    content = content.replace(/text-slate-100/g, 'text-surface-900');
    content = content.replace(/text-slate-200/g, 'text-surface-900');
    content = content.replace(/text-slate-300/g, 'text-surface-900');
    content = content.replace(/text-slate-400/g, 'text-surface-800');
    content = content.replace(/text-slate-500/g, 'text-surface-800');
    content = content.replace(/text-slate-600/g, 'text-surface-800/70');
    content = content.replace(/text-white/g, 'text-surface-900');
    
    // Borders
    content = content.replace(/border-slate-800/g, 'border-surface-200 border-2');
    content = content.replace(/border-slate-700/g, 'border-surface-300 border-2');
    content = content.replace(/border-slate-600/g, 'border-surface-300 border-2');
    
    // Hover effects
    content = content.replace(/hover:bg-slate-800\/[0-9]+/g, 'hover:bg-surface-100');
    content = content.replace(/hover:bg-slate-800/g, 'hover:bg-surface-100');
    content = content.replace(/hover:border-slate-700/g, 'hover:border-surface-300');
    
    fs.writeFileSync(filePath, content, 'utf8');
  }
});
console.log('Done replacing slate colors!');
