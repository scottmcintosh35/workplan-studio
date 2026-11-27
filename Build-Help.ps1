[CmdletBinding()]
param([string]$Root,[switch]$CheckOnly)
$ErrorActionPreference='Stop'
if(!$Root){$Root=$PSScriptRoot}
$utf8=[Text.UTF8Encoding]::new($false)
$topics=[ordered]@{}
function Parts([string]$s){@($s -split ',' | ForEach-Object {$_.Trim()} | Where-Object {$_})}
foreach($file in Get-ChildItem -LiteralPath (Join-Path $Root 'content\help') -Filter '*.md' -File | Sort-Object Name){
 $id=$file.BaseName
 if($id -cnotmatch '^[a-z0-9]+(-[a-z0-9]+)*$'){throw "Invalid topic ID $id"}
 $source=[IO.File]::ReadAllText($file.FullName).Replace("`r`n","`n")
 $match=[regex]::Match($source,'(?s)^---\n(.*?)\n---\n(.*)$')
 if(!$match.Success){throw "Missing front matter in $id"}
 $meta=@{}
 foreach($line in $match.Groups[1].Value.Split("`n")){
  if($line -notmatch '^([a-z-]+):\s*(.*?)\s*$'){throw "Invalid front matter in $id"}
  if($meta.ContainsKey($Matches[1])){throw "Repeated field in $id"}
  $meta[$Matches[1]]=$Matches[2]
 }
 foreach($key in 'title','category','tags','related','applies-to'){if(!$meta[$key]){throw "Missing $key in $id"}}
 if($meta['applies-to'] -cnotin 'project','planner','both'){throw "Invalid applies-to in $id"}
 $body=$match.Groups[2].Value.Trim()
 if($id -eq 'whats-new'){$body+="`n`n"+[IO.File]::ReadAllText((Join-Path $Root CHANGELOG.md))}
 $topics[$id]=[ordered]@{id=$id;title=$meta.title;category=$meta.category;tags=@(Parts $meta.tags);related=@(Parts $meta.related);applies=$meta['applies-to'];commands=@(Parts $meta.commands);body=$body}
}
foreach($id in 'welcome','shortcuts','about','whats-new'){if(!$topics.Contains($id)){throw "Missing built-in topic $id"}}
foreach($topic in $topics.Values){
 $refs=@($topic.related)
 foreach($link in [regex]::Matches($topic.body,'\[[^\]]+\]\(([^)]*)\)')){
  $path=$link.Groups[1].Value
  if($path -cnotmatch '^(?:\./)?([a-z0-9-]+)\.md$'){throw "Unsupported article link $path in $($topic.id); use topic-id.md"}
  $refs+=$Matches[1]
 }
 foreach($ref in $refs){if(!$topics.Contains($ref)){throw "Broken topic link $ref in $($topic.id)"}}
}
if(!$CheckOnly){
 $json=ConvertTo-Json -InputObject @($topics.Values) -Depth 6 -Compress
 $target=Join-Path $Root 'web/help-content.js';$temp=$target+'.'+[guid]::NewGuid()+'.tmp'
 try{[IO.File]::WriteAllText($temp,"window.CountyHelpContent = $json;",$utf8)
 if(Test-Path -LiteralPath $target){$previous=$temp+'.previous';[IO.File]::Replace($temp,$target,$previous);[IO.File]::Delete($previous)}else{[IO.File]::Move($temp,$target)}}finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
}
Write-Output "Validated $($topics.Count) help topics."
