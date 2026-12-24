# Shuffle a list in Ruby. Set QRANDOM_KEY to your API key first.
require "json"
require "net/http"

uri = URI("https://www.qrandom.org/api/v1/shuffle")
uri.query = URI.encode_www_form(items: "Ann,Ben,Chloe,Diego")

request = Net::HTTP::Get.new(uri)
request["x-api-key"] = ENV["QRANDOM_KEY"]
response = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |http| http.request(request) }
answer = JSON.parse(response.body)
abort("request failed: #{answer["error"]}") unless response.is_a?(Net::HTTPSuccess)

puts "Order: #{answer["result"].join(", ")}"
puts "Proof: #{answer["proof"]["url"]}"
