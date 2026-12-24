// Three UUIDs in Java 11 or later, as plain text. Set QRANDOM_KEY to your API key first.
//
//   java Java.java
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

public class Java {
    public static void main(String[] args) throws Exception {
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create("https://www.qrandom.org/api/v1/uuids?count=3&output=text"))
                .header("x-api-key", System.getenv("QRANDOM_KEY"))
                .build();
        HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            System.err.println("request failed: " + response.body());
            System.exit(1);
        }
        System.out.print(response.body());
        System.out.println("Proof: " + response.headers().firstValue("x-proof-url").orElse(""));
    }
}
