Pod::Spec.new do |s|
  s.name           = 'PijuDragMenu'
  s.version        = '1.0.0'
  s.summary        = 'A row with the native context menu that turns into a drag, and the list that takes the drop.'
  s.author         = 'PiJu'
  s.homepage       = 'https://piju.app'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
